import { useEffectEvent, useEffect, useRef, useState } from 'react';
import { Timer, Volume2, VolumeX, Eye, Mic } from 'lucide-react';

import type { SentFrame } from '../types';
import { type Orchard, duration, varieties } from './game';
import { sprite } from './art';
import { animate, swoosh } from './render';
import copy from './copy';

type BoardProps = {
  en: boolean;
  game: Orchard;
  ms: number;
  elapsed: () => number;
  frame?: HTMLCanvasElement;
  sent?: SentFrame;
};

const byPoints = [...varieties].sort((a, b) => b.points - a.points);

function FruitIcon({ name }: { name: string }) {
  const icon = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    icon.current?.getContext('2d')?.drawImage(sprite(name), 0, 0, 80, 80);
  }, [name]);
  return <canvas ref={icon} width={80} height={80} aria-hidden="true" />;
}

function GameGuide({ en, sent }: Pick<BoardProps, 'en' | 'sent'>) {
  const tips = copy[en ? 'en' : 'zh'].examples;
  const view = en ? 'AI Hero’s view' : 'AI 侠客的视野';
  return (
    <aside className="fruit-feed" aria-label={en ? 'Game guide' : '玩法提示'}>
      <figure className="fruit-preview">
        <figcaption>
          <Eye size={17} />
          {view}
        </figcaption>
        <div className="fruit-view">
          {sent && <img src={'data:image/jpeg;base64,' + sent.jpeg} alt={view} />}
        </div>
      </figure>
      <section className="fruit-values">
        <h3>{en ? 'Points per fruit' : '水果分值'}</h3>
        <ul>
          {byPoints.map((fruit) => (
            <li key={fruit.name}>
              <FruitIcon name={fruit.name} />
              <span>{en ? fruit.english : fruit.name}</span>
              <strong>{fruit.points}</strong>
            </li>
          ))}
        </ul>
      </section>
      <section className="fruit-tips">
        <h3>
          <Mic size={16} />
          {en ? 'Try saying' : '试试这样说'}
        </h3>
        {tips.slice(0, 2).map((tip) => (
          <p key={tip}>{en ? '“' + tip + '”' : '「' + tip + '」'}</p>
        ))}
      </section>
    </aside>
  );
}

/** 展示玩家和 AI 的实时得分，结束后只保留双方成绩。 */
export function Board({ en, game, ms, elapsed, frame, sent }: BoardProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [sound, setSound] = useState(true);
  const audio = useRef<AudioContext | null>(null);
  const over = ms >= duration;
  const effect = game.effects.at(-1);
  useEffect(() => {
    if (!over) return animate(canvas.current!, game, elapsed, frame);
  }, [game, elapsed, over, frame]);
  useEffect(() => {
    if (!over && window.AudioContext) audio.current = new AudioContext();
    return () => {
      void audio.current?.close();
      audio.current = null;
    };
  }, [over]);
  const playCut = useEffectEvent(() => {
    if (sound && audio.current) swoosh(audio.current);
  });
  useEffect(() => {
    if (effect) playCut();
  }, [effect]);
  const hero = copy[en ? 'en' : 'zh'].assistantName;
  const soundLabel = en ? ['Mute effects', 'Enable effects'] : ['关闭切割音效', '开启切割音效'];
  const player = en ? 'You' : '你';
  const scores = [
    {
      name: hero,
      score: game.score,
      cuts: game.cuts,
      className: 'fruit-score',
    },
    {
      name: player,
      score: game.playerScore,
      cuts: game.playerCuts,
      className: 'fruit-player',
    },
  ];
  const time = Math.ceil((duration - ms) / 1000);
  return (
    <div className="fruit-game" data-over={over || undefined}>
      <div className="fruit-arena">
        <canvas
          ref={canvas}
          className="fruit-field"
          role="img"
          aria-label={en ? 'Tap or swipe to slice fruit' : '点按或滑动切水果'}
        />
        {!over && (
          <div className="fruit-top">
            {scores.map(({ name, score, className }) => (
              <div className={className} key={name}>
                <strong key={score}>
                  {score}
                  <span>{en ? ' pts' : ' 分'}</span>
                </strong>
                <b>{name}</b>
              </div>
            ))}
            <div className={'fruit-clock' + (time <= 10 ? ' rush' : '')}>
              <Timer />
              {time}
            </div>
            <div className="fruit-tools">
              <button
                type="button"
                data-ghost
                aria-label={soundLabel[sound ? 0 : 1]}
                onClick={() => {
                  if (!sound) void audio.current?.resume();
                  setSound(!sound);
                }}
              >
                {sound ? <Volume2 /> : <VolumeX />}
              </button>
            </div>
          </div>
        )}
        {over && (
          <div className="fruit-done">
            <b>{en ? 'Round over' : '本局结束'}</b>
            {scores.map(({ name, score, cuts, className }) => (
              <div className={className} key={name}>
                <span>{name}</span>
                <strong>
                  {score}
                  {en ? ' pts' : ' 分'}
                </strong>
                <span>
                  {cuts}
                  {en ? ' fruit' : ' 个'}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
      {!over && <GameGuide en={en} sent={sent} />}
    </div>
  );
}
