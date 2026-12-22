import { useEffect, useMemo, useState } from "react";
import type { MidiTransport } from "../../midi/types.ts";
import { MAX_PROFILE_NAME, ProfilesClient, profileNameError, type Profile, type ProfileStatus } from "./protocol.ts";
import "../sketchbook/sketchbook.css";

export function ProfileRow({ profile, current, onRename }: { profile: Profile; current: boolean; onRename: (name: string) => Promise<void> }) {
  const [draft, setDraft] = useState<string>(), [busy, setBusy] = useState(false);
  const error = draft === undefined ? "" : profileNameError(draft.trim()), number = profile.index + 1;
  return (
    <li className="sketchIdea profileRow">
      <strong className="profileNumber">{number}</strong>
      <div className="sketchIdeaText">
        {draft !== undefined ? (
          <form className="sketchRename" onSubmit={event => {
            event.preventDefault();
            if (error) return;
            setBusy(true);
            onRename(draft.trim()).then(() => setDraft(undefined), () => undefined).finally(() => setBusy(false));
          }}>
            <input aria-label={`New name for profile ${number}`} value={draft} maxLength={MAX_PROFILE_NAME} autoFocus aria-invalid={!!error} aria-describedby={`profile-error-${number}`} onChange={event => setDraft(event.target.value)} />
            <button type="submit" className="primary" disabled={!!error || busy}>Save</button>
            <button type="button" onClick={() => setDraft(undefined)}>Cancel</button>
            <span className="sketchErrors" id={`profile-error-${number}`}>{error}</span>
          </form>
        ) : <strong className="sketchIdeaName">{profile.used ? profile.name : <span className="muted">Empty</span>}{current && <span className="sketchBadge" title="The profile last loaded or saved on the HexBoard">Last used</span>}</strong>}
        {profile.used && <span className="muted">{[profile.sound, profile.tuning, profile.layout, profile.scale].filter(Boolean).join(" · ")}</span>}
      </div>
      <div className="sketchIdeaActions">
        {profile.used && draft === undefined && <button type="button" onClick={() => setDraft(profile.name)}>Rename</button>}
      </div>
    </li>
  );
}

export function ProfilesView({ transport }: { transport: MidiTransport }) {
  const client = useMemo(() => new ProfilesClient(transport), [transport]);
  const [status, setStatus] = useState<ProfileStatus | null>(null), [profiles, setProfiles] = useState<Profile[] | null>(null);
  const [message, setMessage] = useState(""), [renames, setRenames] = useState(0);
  useEffect(() => {
    let stopped = false, timer = 0, seen: number | undefined;
    const look = async () => {
      let next = 2000;
      try {
        const now = await client.status();
        if (stopped) return;
        setStatus(now);
        if (now.revision !== seen) {
          const list = await client.all(now.count);
          if (stopped) return;
          setProfiles(list); seen = now.revision;
        }
        setMessage("");
      } catch (error) { if (stopped) return; setMessage((error as Error).message); next = 4000; }
      timer = window.setTimeout(look, next);
    };
    void look();
    return () => { stopped = true; window.clearTimeout(timer); };
  }, [client, renames]);
  return (
    <section className="sketchbookPage">
      <div className="workspaceHeading"><h2>Profiles</h2>{profiles && <span className="muted">{profiles.filter(p => p.used).length} of {profiles.length} used</span>}</div>
      {message && <p className="status" role="status">{message}</p>}
      <div className="panel sketchPanel">
        <p className="muted">Each profile keeps a whole way of playing: the sound, tuning, layout, scale, colours, arpeggiator, metronome, Dynamic JI, pedal and MIDI settings. Save and load them on your HexBoard, under Setup → Profiles. Key feel, brightness and volume stay the same in every profile.</p>
        {!profiles ? !message && <p className="muted">Reading profiles…</p> : (
          <ol className="sketchIdeas">
            {profiles.map(profile => <ProfileRow key={profile.index} profile={profile} current={status?.current === profile.index + 1}
              onRename={async name => {
                try { await client.rename(profile.index, name); setMessage(""); setRenames(n => n + 1); }
                catch (error) { setMessage((error as Error).message); throw error; }
              }} />)}
          </ol>)}
      </div>
    </section>
  );
}
