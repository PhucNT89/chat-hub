import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const assets = [
  ['app-logo-0.8.7.png.b64', 'build/app-logo-0.8.7.png'],
  ['icon.png.b64', 'build/icon.png'],
  ['ChatHubIcon-0.8.7.icns.b64', 'build/ChatHubIcon-0.8.7.icns'],
  ['ChatHubIcon-0.8.7.ico.b64', 'build/ChatHubIcon-0.8.7.ico'],
  ['tray-icon-0.8.7.png.b64', 'build/tray-icon-0.8.7.png'],
  ['tray-icon-win-0.8.7.png.b64', 'build/tray-icon-win-0.8.7.png'],
  ['zalo-0.8.7.png.b64', 'build/notification-icons/zalo-0.8.7.png'],
  ['telegram-0.8.7.png.b64', 'build/notification-icons/telegram-0.8.7.png'],
  ['messenger-0.8.7.png.b64', 'build/notification-icons/messenger-0.8.7.png'],
  ['instagram-0.8.7.png.b64', 'build/notification-icons/instagram-0.8.7.png'],
  ['whatsapp-0.8.7.png.b64', 'build/notification-icons/whatsapp-0.8.7.png'],
  ['muse-0.8.7.png.b64', 'build/notification-icons/muse-0.8.7.png'],
  ['chatgpt-0.8.7.png.b64', 'build/notification-icons/chatgpt-0.8.7.png'],
];
for (const [source, destination] of assets) {
  const encoded = fs.readFileSync(path.join(root, 'build/assets', source), 'utf8');
  const target = path.join(root, destination);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, Buffer.from(encoded, 'base64'));
}
console.log('Đã khôi phục logo và biểu tượng Chat Hub.');
