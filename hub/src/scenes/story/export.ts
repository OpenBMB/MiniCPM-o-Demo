import type { Book } from './narrate';

// Only the final pages travel with the downloaded book. No microphone,
// service URL, tool history or untrusted HTML.
export function download(book: Book, en: boolean) {
  const content = JSON.stringify(
    book.pages.map((p) => ({
      image: p.image,
      text: p.reading?.text,
      audio: p.reading?.audio,
    })),
  ).replace(/</g, '\\u003c');
  const title = book.title.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const model = (book.model || 'MiniCPM-o 5.5')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
  const aiNotice = en
    ? `Story text and voice narration were generated with AI (${model}) for personal reading and sharing.`
    : `本绘本文字与配音由 AI（${model}）辅助生成，仅供个人阅读与分享。`;
  const html = `<!doctype html><html lang="${en ? 'en' : 'zh-CN'}"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<meta name="generator" content="${model} (AI-generated)">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; media-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<title>${title}</title>
<style>body{margin:0;background:#f5f1e7;color:#273456;text-align:center;font:16px system-ui}main{margin:3vh auto;width:min(94%,850px)}h1{font:600 clamp(24px,4vw,34px) serif;overflow-wrap:anywhere}img{width:100%;max-height:52vh;object-fit:contain;background:#fffefa;border-radius:16px;box-shadow:0 6px 25px #584f3612}p{font:clamp(17px,2.7vw,22px)/1.75 serif;min-height:3em;overflow-wrap:anywhere}button{background:white;border:0;font:inherit;border-radius:24px;padding:10px 15px;cursor:pointer;color:inherit;margin:4px}button:disabled{opacity:.4}#all{background:#273456;color:white}audio{width:min(100%,500px);margin:14px auto;display:block}small{display:block;margin:15px;color:#747577}footer{margin:20px auto 0;padding-top:12px;border-top:1px solid #d9d1bf;font-size:12px;color:#6c6d70}</style>
<main><h1>${title}</h1><img id="art" alt="${en ? 'Illustration' : '手绘插画'}"><p id="words"></p>
<button id="prev">${en ? 'Previous' : '上一页'}</button><button id="all">${en ? 'Play all' : '从头播放'}</button><button id="next">${en ? 'Next' : '下一页'}</button>
<audio controls></audio><small id="note"></small><footer>${aiNotice}</footer></main>
<script>
const pages=${content}, q=s=>document.querySelector(s), player=q('audio');
let index=0,auto=false;
function show(n,play=false){
 const p=pages[n];index=n;auto=play;
 q('#prev').disabled=n===0;q('#next').disabled=n===pages.length-1;
 q('#words').textContent=p.text;q('#art').src=p.image;player.src=p.audio;
 q('#note').textContent='${en ? 'Storybook' : '绘本搭档'} · '+(n+1)+' / '+pages.length;
 if(play) player.play().catch(()=>{q('#note').textContent='${en ? 'Press play to continue' : '请点击播放继续'}'});
}
q('#prev').onclick=()=>show(index-1);q('#next').onclick=()=>show(index+1);q('#all').onclick=()=>show(0,true);
player.onended=()=>{if(auto&&index+1<pages.length)show(index+1,true)};
show(0);
</script></html>`;
  const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = book.title.replace(/[\\/:*?"<>|]/g, '_') + '.html';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
