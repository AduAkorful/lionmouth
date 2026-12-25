/** A title that may break between its words, but not in the middle of "quantum-safe". */
export const Unbroken = ({ children }: { children: string }) =>
  children.split(/(quantum-safe)/i).map((part, index) =>
    index % 2 === 1 ? (
      <span key={index} className="whole-words">
        {part}
      </span>
    ) : (
      part
    ),
  );
