// General MIDI percussion, keys 35 to 81.
const DRUM_NAMES = [
  "Bass drum 2", "Bass drum", "Side stick", "Snare", "Hand clap", "Snare 2", "Low floor tom", "Closed hi-hat",
  "High floor tom", "Pedal hi-hat", "Low tom", "Open hi-hat", "Low-mid tom", "High-mid tom", "Crash cymbal",
  "High tom", "Ride cymbal", "Chinese cymbal", "Ride bell", "Tambourine", "Splash cymbal", "Cowbell",
  "Crash cymbal 2", "Vibraslap", "Ride cymbal 2", "High bongo", "Low bongo", "Muted high conga", "Open high conga",
  "Low conga", "High timbale", "Low timbale", "High agogo", "Low agogo", "Cabasa", "Maracas", "Short whistle",
  "Long whistle", "Short guiro", "Long guiro", "Claves", "High wood block", "Low wood block", "Muted cuica",
  "Open cuica", "Muted triangle", "Open triangle",
];
/** What a key plays in a standard drum kit, or undefined for a key outside its list. */
export const drumName = (key) => DRUM_NAMES[key - 35];
