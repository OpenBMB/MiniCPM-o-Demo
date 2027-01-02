import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpenCheck,
  Download,
  LoaderCircle,
  Play,
  RotateCcw,
} from 'lucide-react';
import type { State, Actions } from './studio';
import { download } from './export';

/** 展示绘本配音进度、断点重试和完成后的翻页及下载。 */
export function Reader({ state, actions, en }: { en: boolean; state: State; actions: Actions }) {
  const { book, phase, progress, error } = state;
  const { pages } = book;
  const [selected, select] = useState(0);
  const [notice, announce] = useState('');
  const player = useRef<HTMLAudioElement>(null);
  const auto = useRef(false);
  const busy = phase === 'rendering';
  const index = busy ? progress : selected;
  const page = pages[index];
  function show(n: number, play = false) {
    const audio = player.current!;
    auto.current = play;
    audio.pause();
    select(n);
    announce('');
    const reading = pages[n].reading;
    if (!reading) return;
    audio.src = reading.audio;
    if (play)
      void audio.play().catch(() => announce(en ? 'Press play to continue' : '请点击播放器继续'));
  }
  useEffect(() => {
    const el = player.current;
    return () => el?.pause();
  }, []);
  return (
    <div className="story-reader">
      <div className="story-top">
        <strong>
          <BookOpenCheck />
          {book.title}
        </strong>
        <span>
          {index + 1} / {pages.length}
        </span>
      </div>
      <div className="story-spread">
        <img
          src={page.image}
          alt={en ? 'Illustration ' + (index + 1) : '第 ' + (index + 1) + ' 页原画'}
        />
        <div className="story-copy">
          {busy ? (
            <>
              <LoaderCircle className="story-spin" />
              {en ? 'Narrating page ' + (index + 1) : '正在为第 ' + (index + 1) + ' 页配音'}
              <small>{en ? 'Microphone off. Stay on this page.' : '麦克风已释放，请保留本页'}</small>
              <button data-ghost onClick={actions.cancel}>
                {en ? 'Stop narration' : '停止配音'}
              </button>
            </>
          ) : (
            <>
              {page.reading?.text || page.draft || (en ? 'Waiting for narration' : '本页待配音')}
              <audio
                ref={player}
                controls
                hidden={!page.reading}
                src={page.reading?.audio}
                onEnded={() => {
                  if (auto.current && selected + 1 < pages.length) show(selected + 1, true);
                  else auto.current = false;
                }}
              />
              {notice && <small>{notice}</small>}
              {phase === 'confirm' && (
                <>
                  <small>
                    {en
                      ? `Story finalized (${pages.length} pages). Starting narration opens a separate audio + video session and uses additional model quota.`
                      : `故事已定稿（共 ${pages.length} 页）。开始逐页配音将另开音视频实时会话，并额外消耗模型额度。`}
                  </small>
                  <button className="story-cta" onClick={actions.record}>
                    <Play />
                    {en ? 'Start narration' : '确认并开始配音'}
                  </button>
                </>
              )}
              {phase === 'partial' && (
                <>
                  <small role="alert">{error}</small>
                  <small>
                    {en
                      ? 'Resuming opens a separate audio + video session and uses additional model quota.'
                      : '继续配音将另开音视频实时会话，额外消耗模型额度。'}
                  </small>
                  <button data-ghost className="story-cta" onClick={actions.record}>
                    <RotateCcw />
                    {en ? 'Resume narration' : '继续配音'}
                  </button>
                </>
              )}
            </>
          )}
        </div>
      </div>
      {!busy && (
        <div className="story-nav">
          <button
            data-ghost
            disabled={!index}
            aria-label={en ? 'Previous page' : '上一页'}
            onClick={() => show(index - 1)}
          >
            <ArrowLeft />
          </button>
          {phase === 'ready' && (
            <>
              <button className="story-cta" onClick={() => show(0, true)}>
                <Play />
                {en ? 'Play all' : '从头播放'}
              </button>
              <button
                data-ghost
                onClick={() => download(book, en)}
                title={en ? 'Download an offline HTML book' : '下载可离线播放的 HTML 绘本'}
              >
                <Download />
                {en ? 'Save book' : '保存绘本'}
              </button>
            </>
          )}
          <button
            data-ghost
            disabled={index === pages.length - 1}
            aria-label={en ? 'Next page' : '下一页'}
            onClick={() => show(index + 1)}
          >
            <ArrowRight />
          </button>
        </div>
      )}
      {phase === 'ready' && (
        <small>
          {en
            ? 'Replay this page or save your book for offline reading.'
            : '点击播放器重听本页，保存后可离线翻阅。离开前记得保存。'}
        </small>
      )}
    </div>
  );
}
