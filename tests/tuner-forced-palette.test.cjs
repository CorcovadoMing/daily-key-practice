const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
test('forced palette keeps the tuner needle and active band in system colors',()=>{
 const html=fs.readFileSync('index.html','utf8');
 const forced=html.split('@media(forced-colors:active){')[1]?.split('\n      }')[0]??'';
 assert.match(forced,/\.audio-meter\{forced-color-adjust:none;background:Canvas;outline:1px solid CanvasText/);
 assert.match(forced,/\.audio-meter \.audio-needle\{background:CanvasText;outline:1px solid Canvas/);
 assert.match(forced,/\.audio-meter \.audio-band\.is-active\[data-segment\]\{background:Highlight/);
});
