import { kioskStyles as s } from './kioskStyles.js'

// The video is shown mirrored, so the person's left is the screen's left.
const PROMPTS = {
  straight: { arrow: '●', text: 'Look straight at the camera' },
  left: { arrow: '←', text: 'Turn your head to your left' },
  right: { arrow: '→', text: 'Turn your head to your right' },
}

const COLOURS = { turn: '#f8fafc', hold: '#fde68a', done: '#86efac' }

// The current liveness prompt, drawn over the camera view: the arrow turns yellow
// while the pose is held and green with a tick once the picture is taken.
export default function ChallengePrompt({ prompt }) {
  if (!prompt) return null
  const { arrow, text } = PROMPTS[prompt.pose] ?? PROMPTS.straight
  const colour = COLOURS[prompt.state] ?? COLOURS.turn
  return (
    <div style={s.prompt}>
      <div style={{ ...s.promptArrow, color: colour }}>{prompt.state === 'done' ? '✓' : arrow}</div>
      <div style={s.promptText} aria-live="polite">{text}</div>
      {prompt.hint ? <div style={{ ...s.promptStep, color: colour }}>{prompt.hint}</div> : null}
      {prompt.total > 1 ? <div style={s.promptStep}>Step {prompt.step} of {prompt.total}</div> : null}
    </div>
  )
}
