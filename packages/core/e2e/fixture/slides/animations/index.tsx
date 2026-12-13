import { animate, type Page, type SlideMeta, Step, Steps } from '@open-slide/core';

export const meta: SlideMeta = {
  title: 'Animations Deck',
  createdAt: '2026-01-02T12:00:00.000Z',
};

const fill = {
  width: '100%',
  height: '100%',
  background: '#0b0d12',
  color: '#f2f2ef',
  padding: 120,
  fontFamily: 'system-ui, sans-serif',
} as const;

const card = { fontSize: 48, margin: '24px 0', width: 'fit-content' } as const;

const One: Page = () => (
  <div style={fill}>
    <h1 style={{ fontSize: 96, margin: 0 }}>Animations page one</h1>
  </div>
);

const Two: Page = () => (
  <div style={fill}>
    <h1 style={{ fontSize: 96, margin: 0 }}>Animations page two</h1>
    <p style={card} data-animate="fade trigger=after">
      Auto line
    </p>
    <p style={card} {...animate({ effect: 'fly-in', from: 'left' })}>
      Fly card
    </p>
    <p style={card} data-animate="zoom trigger=with delay=100">
      Zoom badge
    </p>
    <p style={card} data-animate="move x=200 y=0">
      Mover
    </p>
    <p style={card} data-animate="fade-out">
      Leaving
    </p>
  </div>
);

const Three: Page = () => (
  <div style={fill}>
    <h1 style={{ fontSize: 96, margin: 0 }}>Animations page three</h1>
    <Steps>
      <Step>
        <p style={card}>Step line</p>
      </Step>
    </Steps>
    <p style={card} data-animate="wipe">
      Animated line
    </p>
  </div>
);

const Four: Page = () => (
  <div style={fill}>
    <h1 style={{ fontSize: 96, margin: 0 }}>Animations page four</h1>
    <p style={card} data-animate="burn">
      Burning line
    </p>
    <p style={card} data-animate="glitch-out">
      Glitching line
    </p>
  </div>
);

export default [One, Two, Three, Four] satisfies Page[];
