// Short rows sit half a key in from each edge of the ten-key row.
const engineKeys = {
  strings:   ['000111000', '0010000100', '110000011'],
  wavetable: ['011000011', '0100100100', '000011000'],
  sampler:   ['001010000', '1111111111', '001010000'],
};

export function EngineMark({engine}: {engine: keyof typeof engineKeys}) {
  return <svg viewBox="0 0 120 36" aria-hidden="true">
    {engineKeys[engine].map((row, y) => row.split('').map((key, x) =>
      <path key={`${y}-${x}`} fill={x >= 5 ? "var(--key-accent, inherit)" : undefined} opacity={key === '1' ? 1 : 0.18}
        transform={`translate(${6 + 12 * x + (10 - row.length) * 6} ${7 + 11 * y})`}
        d="M0 -6L5.2 -3V3L0 6L-5.2 3V-3Z" />))}
  </svg>;
}
