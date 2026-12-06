// After `expo export --platform web`: adds the SAREE3 favicon and home-screen
// icon to the website's page head (the single-page export doesn't add them).
import fs from 'fs';

const file = 'dist/index.html';
const tags = [
  '<link rel="icon" href="/favicon.ico" sizes="any">',
  '<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png">',
  '<link rel="apple-touch-icon" href="/apple-touch-icon.png">',
].join('\n    ');

let html = fs.readFileSync(file, 'utf8');
if (!html.includes('rel="apple-touch-icon"')) {
  html = html.replace('</title>', `</title>\n    ${tags}`);
  fs.writeFileSync(file, html);
}
console.log('favicon tags in', file);
