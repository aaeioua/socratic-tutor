import { useId } from "react";

/** A few options side by side, one of them chosen. */
export function Choice<Value extends string>(props: {
  name: string;
  options: [Value, string][];
  chosen: Value;
  onChoose: (value: Value) => void;
}) {
  const id = useId();

  return (
    <div role="radiogroup" aria-label={props.name} className="flex w-fit rounded-md border p-0.5 text-sm">
      {props.options.map(([value, name]) => (
        <label
          key={value}
          // The box is hidden, but would make the page longer from outside of it.
          className="relative cursor-pointer rounded-sm px-2.5 py-1 thumb:py-3 text-muted-foreground has-checked:bg-accent has-checked:text-foreground has-focus-visible:ring-[3px] has-focus-visible:ring-ring/50"
        >
          <input
            type="radio"
            name={id}
            className="sr-only"
            checked={props.chosen === value}
            onChange={() => props.onChoose(value)}
          />
          {name}
        </label>
      ))}
    </div>
  );
}
