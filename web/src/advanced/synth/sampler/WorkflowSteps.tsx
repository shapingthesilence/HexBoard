import {Fragment, useState, type ReactNode} from 'react';
import {writeStoredText} from '../../../editor/autosave.ts';
import {workflowLead, type Step, type Way} from './boardCopy.ts';

const key = 'hexboard.advanced.sampler-steps.hidden';
/**
 * Whether the steps are on the page. They are until the player has saved or sent a sound once (from
 * the next visit on), or puts them away; the choice is kept in this browser, and "How it works" brings them back.
 */
export function useWorkflowGuide() {
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem(key) === '1'; } catch { return false; } });
  const keep = (next: boolean) => { setHidden(next); try { writeStoredText(localStorage, key, next ? '1' : '0'); } catch { /* This visit only. */ } };
  /** The player has been through the steps: they start put away on the next visit, and stay for this one. */
  const learned = () => { try { writeStoredText(localStorage, key, '1'); } catch { /* This visit only. */ } };
  return {shown: !hidden, show: () => keep(false), hide: () => keep(true), learned};
}

/**
 * The sampler's way to the board, as a numbered strip: unlike the synth editors, nothing here
 * reaches the HexBoard until it is saved or sent. `controls` gives a step its button or file
 * chooser in place of its title, and `ways` gives each way of the last step its buttons.
 */
export function WorkflowSteps({steps, controls, ways, more, onHide, busy}: {steps: Step[]; controls: Partial<Record<Step['id'], ReactNode>>; ways: Record<Way['id'], ReactNode>; more?: ReactNode; onHide: () => void; busy?: {way: Way['id']; text: string}}) {
  return <section className="sampler-steps" aria-label="From recordings to your HexBoard">
    <p className="sampler-steps-lead">{workflowLead}
      <span>{more}<button type="button" title="The same controls move to the toolbar. “How it works” brings the steps back." onClick={onHide}>Hide steps</button></span></p>
    <ol>
      {steps.map((step, index) => <li key={step.id} data-state={step.state} aria-current={step.state === 'next' ? 'step' : undefined}>
        <span className="sampler-step-number" aria-hidden="true">{step.state === 'done' ? '✓' : index + 1}</span>
        <div>
          {controls[step.id] ? <span className="sampler-step-controls">{controls[step.id]}</span> : <strong>{step.title}</strong>}
          <small>{step.note}</small>
          {step.ways && <div className="sampler-ways">{step.ways.map((way, at) => <Fragment key={way.id}>
            {at > 0 && <span className="sampler-ways-or">or</span>}
            <div role="group" aria-label={way.title} data-done={way.done || undefined}>
              <strong>{way.done && <span aria-label="Done">✓ </span>}{way.title}</strong>
              <span className="sampler-step-controls">{ways[way.id]}</span>
              {/* Work in progress is told where the button that began it is. */}
              <small role={busy?.way === way.id ? 'status' : undefined} data-busy={busy?.way === way.id || undefined}>{busy?.way === way.id ? busy.text : way.note}</small>
            </div>
          </Fragment>)}</div>}
        </div>
      </li>)}
    </ol>
  </section>;
}
