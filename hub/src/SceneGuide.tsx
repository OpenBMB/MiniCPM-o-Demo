import type { ComponentType } from 'react';
import './scene-guide.css';

type DrawingComponent = ComponentType<{ index: number }>;
const artwork = import.meta.glob<DrawingComponent>('./scenes/*/IntroIllustrations.tsx', {
  eager: true,
  import: 'default',
});

function StepNumber({ index }: { index: number }) {
  return (
    <text x="80" y="80" textAnchor="middle" fontSize="48" fill="#534268" stroke="none">
      {index + 1}
    </text>
  );
}

export function SceneGuide({
  scene,
  copy,
}: {
  scene: string;
  copy: { intro: string; steps: { title: string; text: string }[] };
}) {
  const Drawing = artwork[`./scenes/${scene}/IntroIllustrations.tsx`] ?? StepNumber;
  return (
    <div className="scene-guide" data-scene={scene}>
      <h2>{copy.intro}</h2>
      <ol>
        {copy.steps.map(({ title, text }, index) => (
          <li key={title}>
            <svg
              aria-hidden="true"
              viewBox="0 0 160 128"
              stroke="#534268"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="3"
              fill="none"
            >
              <circle
                cx="80"
                cy="64"
                r="61"
                fill={['#f2edff', '#fff1de', '#e2f7f4'][index]}
                stroke="none"
              />
              <Drawing index={index} />
            </svg>
            <div>
              <h3>{title}</h3>
              <p>{text}</p>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
