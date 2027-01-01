# Documentation

Choose a guide by what you need to do.

## Playing And Editing

| Guide | Use it for |
| --- | --- |
| [User manual](user-manual.md) | Hardware, playing, menus, defaults, saving, updates, and recovery |
| Manual tab in HexBoard Sync | The same ground as lessons to follow on a simulated or connected board, and a reference of every menu page; its text is [`manual/`](../manual) |
| [HexBoard Sync guide](web-app-guide.md) | Browser connection, editing, previews, libraries, and backups |
| [MPE setup](mpe-microtonal-setup.md) | Matching external MIDI receivers, bend ranges, and channels |
| [Sequencer manuals](sequencer/README.txt) | Optional sequencer controls, playback, files, and USB Backup |

These guides describe observable behavior and meaningful choices. Keep source
ownership, scheduling, transfer internals, and developer verification out of them.
Describe screen details only when needed to find a control or understand its use.

## Developing And Integrating

| Reference | Owns |
| --- | --- |
| [Repository README](../README.md) | Overview, repository layout, build setup, and flashing entry point |
| [Contributing](../CONTRIBUTING.md) | Setup, a first change, where things are, and the rules that catch people out |
| [How a note plays](how-a-note-plays.md) | The path from a key press to sound, for people new to the code |
| [Developer guide](developer-guide.md) | Firmware architecture, ownership, runtime, settings/storage, risks, and edit recipes |
| [Sample tuning](sampler-tuning.md) | Shared tuning analysis, reference audition and loop suggestions |
| [Sampler roadmap](sampler-roadmap.md) | Proposed future modulation/effects; explicitly unimplemented |
| [Apps](apps.md) | Writing, building and testing apps, and what the firmware guarantees them |
| [Classic sampler](compact-sampler.md) | Sample conversion, capacity, engine ownership, and verification |
| [Delegated control](delegated-control.md) | Host takeover protocol and runtime gates |
| [Preset sync](preset-sync-sysex.md) | Implemented transfer protocol, capabilities, and object schemas |
| [Interactive manual](developer-guide.md#interactive-manual) | Lesson and reference format, the firmware simulator, and the manual check and export |
| [Course repertoire](course-repertoire.md) | Melody sources, rights references, and teaching adaptations |
| [Curriculum](curriculum.md) | Current course inventory, planned pathway, teaching standards, and content acceptance |
| [Course files](course-format.md) | Portable user courses, fingering rules, timing, and authoring ownership |
| [Web development](../web/README.md) | App source ownership, development, deployment, and integration constraints |
| [Factory library](../factory-library/README.md) | Authoring factory content and generating images |
| [Sequencer requirements](sequencer/requirements/README.txt) | Current behavior contracts with stable requirement IDs |
| [Sequencer layouts](sequencer/layouts/README.txt) | Interaction and screen-layout references |

Keep detailed facts with their owner and link from other guides. Protocol
references describe wire and object contracts; the developer guide describes
runtime implementation. Existing import compatibility belongs in the relevant
schema reference, without a migration narrative.

## Proposed Designs

[Learning program](learning-program-plan.md) records product direction and
proposed learning milestones.
The [curriculum](curriculum.md) separates included courses from planned content.

[Architecture proposals](architecture-proposals.md) describe unimplemented
refactors for review. The [shared platform plan](shared-platform-plan.md)
covers the remaining steps toward more app memory and code shared with Advanced.
The [sampler presets plan](sampler-presets-plan.md) records the now-implemented
sampler sounds and larger library, with measurements. [Preset-sync extensions](preset-sync-proposals.md) contain
unimplemented protocol designs. Neither is a supported product contract.

New contributors start with [CONTRIBUTING.md](../CONTRIBUTING.md). The full ownership and
verification rules live in [AGENTS.md](../AGENTS.md).
