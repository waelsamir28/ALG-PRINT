import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const config = JSON.parse(await readFile(path.join(root, 'capacitor.config.json'), 'utf8'));
const appId = config.appId;
if (!appId || !/^[A-Za-z][A-Za-z0-9_.]*$/.test(appId)) {
  throw new Error('capacitor.config.json must contain a valid appId.');
}

const javaPackagePath = appId.replaceAll('.', path.sep);
const source = path.join(root, 'native', 'android', 'PrinterPlugin.java');
const javaDirectory = path.join(root, 'android', 'app', 'src', 'main', 'java', javaPackagePath);
const pluginTarget = path.join(javaDirectory, 'PrinterPlugin.java');
const activityPath = path.join(javaDirectory, 'MainActivity.java');
const manifestPath = path.join(root, 'android', 'app', 'src', 'main', 'AndroidManifest.xml');

await mkdir(javaDirectory, { recursive: true });
await copyFile(source, pluginTarget);

let activity = await readFile(activityPath, 'utf8');
if (!activity.includes('registerPlugin(PrinterPlugin.class)')) {
  if (!activity.includes('import android.os.Bundle;')) {
    const packageLine = activity.match(/^package [^;]+;\s*$/m);
    if (packageLine) {
      activity = activity.replace(packageLine[0], `${packageLine[0]}\n\nimport android.os.Bundle;`);
    } else {
      activity = `import android.os.Bundle;\n${activity}`;
    }
  }

  const onCreate = /public\s+void\s+onCreate\s*\(\s*Bundle\s+savedInstanceState\s*\)\s*\{/;
  if (onCreate.test(activity)) {
    activity = activity.replace(onCreate, (match) => `${match}\n        registerPlugin(PrinterPlugin.class);`);
  } else {
    const classOpening = /(public\s+class\s+MainActivity\s+extends\s+BridgeActivity\s*\{)/;
    if (!classOpening.test(activity)) {
      throw new Error('Could not locate the generated MainActivity BridgeActivity class.');
    }
    activity = activity.replace(
      classOpening,
      `$1\n    @Override\n    public void onCreate(Bundle savedInstanceState) {\n        registerPlugin(PrinterPlugin.class);\n        super.onCreate(savedInstanceState);\n    }\n`
    );
  }
  await writeFile(activityPath, activity);
}

let manifest = await readFile(manifestPath, 'utf8');
const permissions = [
  'android.permission.INTERNET',
  'android.permission.ACCESS_NETWORK_STATE',
  'android.permission.ACCESS_WIFI_STATE',
  'android.permission.CHANGE_WIFI_MULTICAST_STATE',
];
const manifestLines = manifest.split(/\r?\n/).filter((line) =>
  !permissions.some((permission) => line.includes(`android:name="${permission}"`))
);
const applicationIndex = manifestLines.findIndex((line) => line.includes('<application'));
if (applicationIndex < 0) throw new Error('Could not locate <application> in AndroidManifest.xml.');
manifestLines.splice(
  applicationIndex,
  0,
  ...permissions.map((permission) => `    <uses-permission android:name="${permission}" />`)
);
manifest = manifestLines.join('\n');
await writeFile(manifestPath, manifest);

console.log(`Installed PrinterPlugin and permissions for ${appId}.`);
