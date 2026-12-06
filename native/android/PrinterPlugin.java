package com.algammal.algprint;

import android.app.Activity;
import android.content.Context;
import android.net.Uri;
import android.net.nsd.NsdManager;
import android.net.nsd.NsdServiceInfo;
import android.net.wifi.DhcpInfo;
import android.net.wifi.WifiManager;
import android.os.Handler;
import android.os.Looper;
import android.os.ParcelFileDescriptor;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintDocumentInfo;
import android.print.PrintManager;
import android.print.PageRange;
import android.os.CancellationSignal;
import android.os.Bundle;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.NetworkInterface;
import java.net.Socket;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Enumeration;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

/**
 * Native printer bridge for ALG PRINT. Uses Android's built-in print framework and
 * Java sockets only; no third-party Capacitor print plugin or Gradle dependency.
 */
@CapacitorPlugin(name = "PrinterPlugin")
public class PrinterPlugin extends Plugin {
    private static final int CONNECT_TIMEOUT_MS = 800;
    private static final int[] PRINT_PORTS = new int[] {9100, 631, 515};
    private static final long SCAN_TIMEOUT_MS = 9000L;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());

    @PluginMethod
    public void discoverPrinters(PluginCall call) {
        final long startedAt = System.currentTimeMillis();
        final ConcurrentHashMap<String, PrinterRecord> found = new ConcurrentHashMap<>();
        final ExecutorService scanner = Executors.newFixedThreadPool(96);
        final List<NsdManager.DiscoveryListener> discoveryListeners =
                Collections.synchronizedList(new ArrayList<>());

        for (String ip : getLocalSubnetHosts()) {
            for (int port : PRINT_PORTS) {
                scanner.execute(() -> {
                    if (isPortOpen(ip, port, CONNECT_TIMEOUT_MS)) {
                        addPrinter(found, ip, port, defaultNameForPort(port));
                    }
                });
            }
        }

        startNsdDiscovery(found, discoveryListeners);
        mainHandler.postDelayed(() -> {
            stopNsdDiscovery(discoveryListeners);
            scanner.shutdownNow();
            List<PrinterRecord> sorted = new ArrayList<>(found.values());
            Collections.sort(sorted, (a, b) -> {
                int byName = a.name.compareToIgnoreCase(b.name);
                return byName != 0 ? byName : a.ip.compareTo(b.ip);
            });
            JSArray printers = new JSArray();
            for (PrinterRecord printer : sorted) {
                printers.put(printer.toJsObject());
            }
            JSObject result = new JSObject();
            result.put("printers", printers);
            result.put("durationMs", System.currentTimeMillis() - startedAt);
            call.resolve(result);
        }, SCAN_TIMEOUT_MS);
    }

    @PluginMethod
    public void testPrinter(PluginCall call) {
        final String ip = call.getString("ip", "").trim();
        if (!isValidIpv4(ip)) {
            call.reject("عنوان IP غير صالح.");
            return;
        }

        final ExecutorService worker = Executors.newSingleThreadExecutor();
        worker.execute(() -> {
            List<Integer> openPorts = new ArrayList<>();
            for (int port : PRINT_PORTS) {
                if (isPortOpen(ip, port, CONNECT_TIMEOUT_MS)) {
                    openPorts.add(port);
                }
            }
            JSObject result = new JSObject();
            result.put("online", !openPorts.isEmpty());
            JSArray ports = new JSArray();
            for (Integer port : openPorts) ports.put(port);
            result.put("openPorts", ports);
            if (!openPorts.isEmpty()) {
                result.put("printer", makePrinter(ip, openPorts.get(0), "طابعة شبكة (" + ip + ")"));
            }
            call.resolve(result);
            worker.shutdown();
        });
    }

    @PluginMethod
    public void printPdfFile(PluginCall call) {
        final String path = call.getString("filePath", "").trim();
        final String printerName = call.getString("printerName", "نظام طباعة أندرويد الافتراضي");
        final String printerIp = call.getString("printerIp", "");
        final String paperSize = call.getString("paperSize", "A4").toUpperCase(Locale.ROOT);
        final String duplex = call.getString("duplex", "simplex");
        final int copies = Math.max(1, Math.min(999, call.getInt("copies", 1)));
        final String color = call.getString("color", "bw");
        final int pageCount = Math.max(1, call.getInt("pageCount", 1));

        if (path.isEmpty()) {
            call.reject("مسار ملف PDF مطلوب.");
            return;
        }

        Activity activity = getActivity();
        if (activity == null) {
            call.reject("تعذر فتح نافذة الطباعة على هذا الجهاز.");
            return;
        }

        activity.runOnUiThread(() -> {
            try {
                PrintManager printManager = (PrintManager) activity.getSystemService(Context.PRINT_SERVICE);
                if (printManager == null) {
                    call.reject("خدمة الطباعة غير متاحة على الجهاز.");
                    return;
                }

                PrintAttributes.MediaSize mediaSize = mediaSizeFor(paperSize);
                PrintAttributes.Builder attributes = new PrintAttributes.Builder()
                        .setMediaSize(mediaSize)
                        .setColorMode("color".equalsIgnoreCase(color)
                                ? PrintAttributes.COLOR_MODE_COLOR
                                : PrintAttributes.COLOR_MODE_MONOCHROME);
                if ("duplex-short".equalsIgnoreCase(duplex)) {
                    attributes.setDuplexMode(PrintAttributes.DUPLEX_MODE_SHORT_EDGE);
                } else if ("duplex-long".equalsIgnoreCase(duplex) || "duplex".equalsIgnoreCase(duplex)) {
                    attributes.setDuplexMode(PrintAttributes.DUPLEX_MODE_LONG_EDGE);
                } else {
                    attributes.setDuplexMode(PrintAttributes.DUPLEX_MODE_NONE);
                }

                String destination = printerIp.isEmpty() ? printerName : printerName + " — " + printerIp;
                String jobName = "ALG PRINT · " + destination + " · " + paperSize + " · " + copies + " نسخة";
                printManager.print(jobName, new PdfFilePrintAdapter(getContext(), path, pageCount), attributes.build());

                JSObject result = new JSObject();
                result.put("success", true);
                result.put("message", "تم إرسال ملف PDF إلى نظام الطباعة لاختيار الطابعة واستكمال الإعدادات.");
                call.resolve(result);
            } catch (Exception error) {
                call.reject("تعذر فتح نظام الطباعة: " + error.getMessage(), error);
            }
        });
    }

    @PluginMethod
    public void sendDirectToIp(PluginCall call) {
        final String path = call.getString("filePath", "").trim();
        final String ip = call.getString("ip", "").trim();
        final int requestedPort = call.getInt("port", 9100);
        final int port = requestedPort <= 0 ? 9100 : requestedPort;
        if (!isValidIpv4(ip)) {
            call.reject("عنوان IP غير صالح.");
            return;
        }
        if (port != 9100) {
            call.reject("الإرسال المباشر مخصص لمنفذ RAW 9100.");
            return;
        }
        if (path.isEmpty()) {
            call.reject("مسار ملف PDF مطلوب.");
            return;
        }

        final ExecutorService worker = Executors.newSingleThreadExecutor();
        worker.execute(() -> {
            long bytesSent = 0;
            try (Socket socket = new Socket()) {
                socket.connect(new InetSocketAddress(ip, port), 5000);
                socket.setSoTimeout(10000);
                try (InputStream input = openInputStream(path, getContext());
                     OutputStream output = socket.getOutputStream()) {
                    byte[] buffer = new byte[32 * 1024];
                    int read;
                    while ((read = input.read(buffer)) != -1) {
                        output.write(buffer, 0, read);
                        bytesSent += read;
                    }
                    output.flush();
                }
                JSObject result = new JSObject();
                result.put("success", true);
                result.put("bytesSent", bytesSent);
                result.put("message", "تم إرسال ملف PDF مباشرة إلى " + ip + ":9100.");
                call.resolve(result);
            } catch (Exception error) {
                call.reject("فشل الإرسال المباشر إلى " + ip + ":9100 — " + error.getMessage(), error);
            } finally {
                worker.shutdown();
            }
        });
    }

    private void startNsdDiscovery(
            ConcurrentHashMap<String, PrinterRecord> found,
            List<NsdManager.DiscoveryListener> listeners) {
        Context context = getContext();
        if (context == null) return;
        NsdManager nsdManager = (NsdManager) context.getSystemService(Context.NSD_SERVICE);
        if (nsdManager == null) return;

        String[] serviceTypes = new String[] {"_ipp._tcp.", "_pdl-datastream._tcp."};
        for (String serviceType : serviceTypes) {
            NsdManager.DiscoveryListener listener = new NsdManager.DiscoveryListener() {
                @Override public void onDiscoveryStarted(String type) { }
                @Override public void onDiscoveryStopped(String type) { }
                @Override public void onStartDiscoveryFailed(String type, int errorCode) {
                    try { nsdManager.stopServiceDiscovery(this); } catch (Exception ignored) { }
                }
                @Override public void onStopDiscoveryFailed(String type, int errorCode) {
                    try { nsdManager.stopServiceDiscovery(this); } catch (Exception ignored) { }
                }
                @Override public void onServiceLost(NsdServiceInfo serviceInfo) { }
                @Override public void onServiceFound(NsdServiceInfo serviceInfo) {
                    try {
                        nsdManager.resolveService(serviceInfo, new NsdManager.ResolveListener() {
                            @Override public void onResolveFailed(NsdServiceInfo info, int errorCode) { }
                            @Override public void onServiceResolved(NsdServiceInfo info) {
                                InetAddress host = info.getHost();
                                if (host instanceof Inet4Address) {
                                    int port = info.getPort() > 0 ? info.getPort() : 631;
                                    addPrinter(found, host.getHostAddress(), port, info.getServiceName());
                                }
                            }
                        });
                    } catch (Exception ignored) { }
                }
            };
            listeners.add(listener);
            try {
                nsdManager.discoverServices(serviceType, NsdManager.PROTOCOL_DNS_SD, listener);
            } catch (Exception ignored) {
                listeners.remove(listener);
            }
        }
    }

    private void stopNsdDiscovery(List<NsdManager.DiscoveryListener> listeners) {
        Context context = getContext();
        if (context == null) return;
        NsdManager nsdManager = (NsdManager) context.getSystemService(Context.NSD_SERVICE);
        if (nsdManager == null) return;
        synchronized (listeners) {
            for (NsdManager.DiscoveryListener listener : listeners) {
                try { nsdManager.stopServiceDiscovery(listener); } catch (Exception ignored) { }
            }
            listeners.clear();
        }
    }

    private List<String> getLocalSubnetHosts() {
        int localIp = 0;
        int subnetMask = 0;
        try {
            WifiManager wifi = (WifiManager) getContext().getApplicationContext()
                    .getSystemService(Context.WIFI_SERVICE);
            DhcpInfo dhcp = wifi == null ? null : wifi.getDhcpInfo();
            if (dhcp != null) {
                localIp = littleEndianToBigEndian(dhcp.ipAddress);
                subnetMask = dhcp.netmask == 0 ? 0 : littleEndianToBigEndian(dhcp.netmask);
            }
        } catch (Exception ignored) { }

        if (localIp == 0) {
            try {
                Enumeration<NetworkInterface> interfaces = NetworkInterface.getNetworkInterfaces();
                while (interfaces != null && interfaces.hasMoreElements()) {
                    NetworkInterface networkInterface = interfaces.nextElement();
                    if (!networkInterface.isUp() || networkInterface.isLoopback()) continue;
                    for (java.net.InterfaceAddress address : networkInterface.getInterfaceAddresses()) {
                        InetAddress inet = address.getAddress();
                        if (inet instanceof Inet4Address && !inet.isLoopbackAddress()) {
                            byte[] bytes = inet.getAddress();
                            localIp = ((bytes[0] & 0xff) << 24) | ((bytes[1] & 0xff) << 16)
                                    | ((bytes[2] & 0xff) << 8) | (bytes[3] & 0xff);
                            short prefix = address.getNetworkPrefixLength();
                            subnetMask = prefix <= 0 ? 0 : (int) (0xffffffffL << (32 - Math.min(prefix, 32)));
                            break;
                        }
                    }
                    if (localIp != 0) break;
                }
            } catch (Exception ignored) { }
        }

        List<String> hosts = new ArrayList<>();
        if (localIp == 0) return hosts;
        if (subnetMask == 0) subnetMask = 0xffffff00;

        int prefix = Integer.bitCount(subnetMask);
        if (prefix < 24) {
            subnetMask = 0xffffff00;
            prefix = 24;
        }
        int network = localIp & subnetMask;
        long networkUnsigned = network & 0xffffffffL;
        long broadcast = (networkUnsigned | (~subnetMask & 0xffffffffL));
        long hostCount = broadcast - networkUnsigned - 1;
        if (hostCount > 254) {
            network = localIp & 0xffffff00;
            networkUnsigned = network & 0xffffffffL;
            broadcast = networkUnsigned | 0xffL;
        }
        long start = networkUnsigned + 1;
        long end = broadcast - 1;
        for (long candidate = start; candidate <= end; candidate++) {
            if (candidate == (localIp & 0xffffffffL)) continue;
            String ip = String.format(Locale.US, "%d.%d.%d.%d",
                    (candidate >>> 24) & 0xff, (candidate >>> 16) & 0xff,
                    (candidate >>> 8) & 0xff, candidate & 0xff);
            hosts.add(ip);
        }
        return hosts;
    }

    private static int littleEndianToBigEndian(int value) {
        return ((value & 0xff) << 24) | ((value >>> 8 & 0xff) << 16)
                | ((value >>> 16 & 0xff) << 8) | ((value >>> 24) & 0xff);
    }

    private boolean isPortOpen(String host, int port, int timeoutMs) {
        try (Socket socket = new Socket()) {
            socket.connect(new InetSocketAddress(host, port), timeoutMs);
            return true;
        } catch (Exception ignored) {
            return false;
        }
    }

    private void addPrinter(ConcurrentHashMap<String, PrinterRecord> found, String ip, int port, String name) {
        if (ip == null || ip.isEmpty()) return;
        PrinterRecord printer = found.computeIfAbsent(ip, key -> new PrinterRecord(ip, name));
        printer.addPort(port);
        if (name != null && !name.trim().isEmpty() && !name.equalsIgnoreCase(defaultNameForPort(port))) {
            printer.name = name.trim();
        }
    }

    private static String defaultNameForPort(int port) {
        if (port == 631) return "IPP Network Printer";
        if (port == 515) return "LPD Network Printer";
        return "RAW JetDirect Printer";
    }

    private static JSObject makePrinter(String ip, int port, String name) {
        JSObject printer = new JSObject();
        printer.put("id", "network-" + ip);
        printer.put("name", name);
        printer.put("ip", ip);
        printer.put("port", port);
        printer.put("online", true);
        printer.put("source", "network");
        return printer;
    }

    private static boolean isValidIpv4(String ip) {
        if (ip == null) return false;
        String[] octets = ip.split("\\.", -1);
        if (octets.length != 4) return false;
        for (String octet : octets) {
            if (octet.isEmpty() || octet.length() > 3) return false;
            try {
                int value = Integer.parseInt(octet);
                if (value < 0 || value > 255) return false;
            } catch (NumberFormatException error) {
                return false;
            }
        }
        return true;
    }

    private static PrintAttributes.MediaSize mediaSizeFor(String paperSize) {
        if ("A3".equals(paperSize)) return PrintAttributes.MediaSize.ISO_A3;
        if ("A5".equals(paperSize)) return PrintAttributes.MediaSize.ISO_A5;
        return PrintAttributes.MediaSize.ISO_A4;
    }

    private InputStream openInputStream(String source, Context context) throws IOException {
        Uri uri = Uri.parse(source);
        if ("content".equalsIgnoreCase(uri.getScheme())) {
            InputStream stream = context.getContentResolver().openInputStream(uri);
            if (stream == null) throw new IOException("تعذر فتح ملف PDF.");
            return stream;
        }
        File file = "file".equalsIgnoreCase(uri.getScheme())
                ? new File(uri.getPath())
                : new File(source);
        if (!file.isFile()) throw new IOException("ملف PDF غير موجود: " + file.getAbsolutePath());
        return new FileInputStream(file);
    }

    private static final class PrinterRecord {
        final String ip;
        volatile String name;
        final java.util.Set<Integer> ports = ConcurrentHashMap.newKeySet();
        PrinterRecord(String ip, String name) {
            this.ip = ip;
            this.name = name == null || name.trim().isEmpty() ? "Network Printer" : name.trim();
        }
        void addPort(int port) { ports.add(port); }
        JSObject toJsObject() {
            int selectedPort = ports.contains(9100) ? 9100 : ports.contains(631) ? 631 : 515;
            JSObject result = makePrinter(ip, selectedPort, name);
            JSArray openPorts = new JSArray();
            for (Integer port : ports) openPorts.put(port);
            result.put("openPorts", openPorts);
            return result;
        }
    }

    private static final class PdfFilePrintAdapter extends PrintDocumentAdapter {
        private final Context context;
        private final String path;
        private final int pageCount;
        PdfFilePrintAdapter(Context context, String path, int pageCount) {
            this.context = context.getApplicationContext();
            this.path = path;
            this.pageCount = pageCount;
        }

        @Override
        public void onLayout(PrintAttributes oldAttributes, PrintAttributes newAttributes,
                             CancellationSignal cancellationSignal, LayoutResultCallback callback,
                             Bundle extras) {
            if (cancellationSignal.isCanceled()) {
                callback.onLayoutCancelled();
                return;
            }
            PrintDocumentInfo info = new PrintDocumentInfo.Builder("ALG_PRINT.pdf")
                    .setContentType(PrintDocumentInfo.CONTENT_TYPE_DOCUMENT)
                    .setPageCount(pageCount > 0 ? pageCount : PrintDocumentInfo.PAGE_COUNT_UNKNOWN)
                    .build();
            callback.onLayoutFinished(info, !newAttributes.equals(oldAttributes));
        }

        @Override
        public void onWrite(PageRange[] pages, ParcelFileDescriptor destination,
                            CancellationSignal cancellationSignal, WriteResultCallback callback) {
            try (InputStream input = open(path, context);
                 OutputStream output = new FileOutputStream(destination.getFileDescriptor())) {
                byte[] buffer = new byte[32 * 1024];
                int count;
                while ((count = input.read(buffer)) != -1) {
                    if (cancellationSignal.isCanceled()) {
                        callback.onWriteCancelled();
                        return;
                    }
                    output.write(buffer, 0, count);
                }
                output.flush();
                callback.onWriteFinished(new PageRange[] {PageRange.ALL_PAGES});
            } catch (Exception error) {
                callback.onWriteFailed(error.getMessage());
            } finally {
                try { destination.close(); } catch (Exception ignored) { }
            }
        }

        private static InputStream open(String source, Context context) throws IOException {
            Uri uri = Uri.parse(source);
            if ("content".equalsIgnoreCase(uri.getScheme())) {
                InputStream stream = context.getContentResolver().openInputStream(uri);
                if (stream == null) throw new IOException("تعذر فتح ملف PDF للطباعة.");
                return stream;
            }
            File file = "file".equalsIgnoreCase(uri.getScheme()) ? new File(uri.getPath()) : new File(source);
            if (!file.isFile()) throw new IOException("ملف PDF غير موجود.");
            return new FileInputStream(file);
        }
    }
}
