import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const assets = [
  ['app-logo.png.b64', 'build/app-logo.png'],
  ['icon.png.b64', 'build/icon.png'],
  ['tray-icon.png.b64', 'build/tray-icon.png'],
  ['zalo.png.b64', 'build/notification-icons/zalo.png'],
  ['telegram.png.b64', 'build/notification-icons/telegram.png'],
  ['messenger.png.b64', 'build/notification-icons/messenger.png'],
  ['instagram.png.b64', 'build/notification-icons/instagram.png'],
  ['whatsapp.png.b64', 'build/notification-icons/whatsapp.png'],
];
for (const [source, destination] of assets) {
  const encoded = fs.readFileSync(path.join(root, 'build/assets', source), 'utf8');
  const target = path.join(root, destination);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, Buffer.from(encoded, 'base64'));
}
console.log('Đã khôi phục logo và biểu tượng Chat Hub.');
