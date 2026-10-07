export function ArenaQrCode({
  matrix,
  label,
}: {
  matrix: { size: number; modules: boolean[][] };
  label: string;
}) {
  const cell = 4;
  const size = matrix.size * cell;
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${size} ${size}`}
      className="h-40 w-40 rounded-sm bg-vanta-white p-1"
    >
      {matrix.modules.map((row, y) =>
        row.map((on, x) =>
          on ? (
            <rect
              key={`${x}-${y}`}
              x={x * cell}
              y={y * cell}
              width={cell}
              height={cell}
              fill="#111111"
            />
          ) : null
        )
      )}
    </svg>
  );
}
