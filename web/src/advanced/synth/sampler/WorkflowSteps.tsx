import type {ReactNode} from 'react';
import {workflowLead, type Step} from './boardCopy.ts';

/**
 * The sampler's way to the board, as a numbered strip: unlike the synth editors, nothing here
 * reaches the HexBoard until it is sent. `controls` gives the steps that act their button or
 * file chooser; a step without one is described only.
 */
export function WorkflowSteps({steps, controls}: {steps: Step[]; controls: Partial<Record<Step['id'], ReactNode>>}) {
  return <section className="sampler-steps" aria-label="From recordings to your HexBoard">
    <p className="sampler-steps-lead">{workflowLead}</p>
    <ol>
      {steps.map((step, index) => <li key={step.id} data-state={step.state} aria-current={step.state === 'next' ? 'step' : undefined}>
        <span className="sampler-step-number" aria-hidden="true">{step.state === 'done' ? '✓' : index + 1}</span>
        <div>
          {controls[step.id] ?? <strong>{step.title}</strong>}
          <small>{step.note}</small>
        </div>
      </li>)}
    </ol>
  </section>;
}
