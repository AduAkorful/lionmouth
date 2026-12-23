/** A form for whatever values a contract's function takes. */
import { type ReactNode, useState } from "react";

import { short } from "../data/words.ts";
import type { Field, Part } from "./fields.ts";
import { blank, canBeMoney, type Filled } from "./values.ts";

/** What every field in the form needs to know. */
export interface FormInfo {
  /** What the vault calls each address it knows. */
  known: ReadonlyMap<string, string>;
  /** The id of the field that a hint is about, and of that hint. */
  wrong: { field: string; hint: string } | null;
}

interface FieldsProps {
  /** Goes in front of each field's own id, so that a hint can lead there. */
  id: string;
  parts: readonly Part[];
  filled: readonly Filled[];
  onChange: (filled: Filled[]) => void;
  info: FormInfo;
}

export function ValueFields({ id, parts, filled, onChange, info }: FieldsProps) {
  return parts.map(({ name, about, field }, index) => (
    <ValueField
      key={index}
      id={`${id}.${index}`}
      name={name}
      about={about}
      field={field}
      filled={filled[index] ?? blank(field)}
      onChange={(value) => onChange(replaced(filled, index, value))}
      info={info}
    />
  ));
}

const replaced = <T,>(list: readonly T[], at: number, value: T) =>
  list.map((one, index) => (index === at ? value : one));

interface FieldProps {
  id: string;
  /** Empty for the only value inside something that has a name already. */
  name: string;
  about?: string;
  field: Field;
  filled: Filled;
  onChange: (filled: Filled) => void;
  info: FormInfo;
}

function ValueField({ id, name, about = "", field, filled, onChange, info }: FieldProps) {
  const text = typeof filled === "string" ? filled : "";
  const list = Array.isArray(filled) ? filled : [];
  const isWrong = info.wrong?.field === id;
  const box = {
    id,
    className: isWrong ? "box wrong" : "box",
    "aria-invalid": isWrong,
    "aria-describedby": [about && `${id}-about`, isWrong && info.wrong?.hint]
      .filter(Boolean)
      .join(" "),
    ...(!name && { "aria-label": "Value" }),
  };
  /** One box, with its name above it. */
  const single = (control: ReactNode, note = "") => (
    <div className="field">
      {name && <label htmlFor={id}>{name}</label>}
      <About id={id}>{about}</About>
      {control}
      {note && <p className="small soft">{note}</p>}
    </div>
  );
  /** Several fields under one name. */
  const several = (fields: ReactNode) => (
    <fieldset className="inner" id={id} tabIndex={-1}>
      {name && <legend>{name}</legend>}
      <About id={id}>{about}</About>
      {fields}
    </fieldset>
  );
  const input = (more: { placeholder?: string; mono?: boolean; numeric?: boolean } = {}) => (
    <input
      {...box}
      className={more.mono ? `${box.className} mono` : box.className}
      autoComplete="off"
      autoCapitalize="none"
      spellCheck={false}
      placeholder={more.placeholder}
      inputMode={more.numeric ? "numeric" : undefined}
      value={text}
      onChange={(event) => onChange(event.target.value)}
    />
  );
  const pick = (options: readonly string[], value: string, choose: (value: string) => void) => (
    <select {...box} value={value} onChange={(event) => choose(event.target.value)}>
      <option value="">Pick one</option>
      {options.map((option) => (
        <option key={option}>{option}</option>
      ))}
    </select>
  );

  switch (field.kind) {
    case "number":
      return single(
        input({ placeholder: "0", numeric: field.min === 0n && !canBeMoney(field.type) }),
        numberNote(field.type),
      );
    case "yes-no":
      return single(pick(["yes", "no"], text, onChange));
    case "text":
      return single(input());
    case "word":
      return single(input({ placeholder: "one_word" }));
    case "bytes":
      return single(
        input({ mono: true, placeholder: "0 to 9 and a to f" }),
        field.length === null ? "" : `${2 * field.length} digits`,
      );
    case "address":
      return single(<AddressPick box={box} value={text} onChange={onChange} known={info.known} />);
    case "nothing":
      return single(<p className="soft">Nothing to fill in</p>);
    case "choice":
      return single(
        pick(
          field.cases.map(({ name }) => name),
          text,
          onChange,
        ),
      );
    case "maybe":
      return filled === null ? (
        <div className="field">
          {name && <span>{name}</span>}
          <About id={id}>{about}</About>
          <span className="row tight">
            <span className="soft">Left out</span>
            <button type="button" className="link" onClick={() => onChange([blank(field.of)])}>
              Fill it in<span className="hidden">: {name}</span>
            </button>
          </span>
        </div>
      ) : (
        <div className="field">
          <ValueField
            {...{ name, about, info }}
            id={`${id}.0`}
            field={field.of}
            filled={list[0] ?? blank(field.of)}
            onChange={(value) => onChange([value])}
          />
          <button type="button" className="link small" onClick={() => onChange(null)}>
            Leave it out<span className="hidden">: {name}</span>
          </button>
        </div>
      );
    case "list":
      return several(
        <Items
          name={name}
          count={list.length}
          onAdd={() => onChange([...list, blank(field.of)])}
          onRemove={(at) => onChange(list.filter((_, index) => index !== at))}
        >
          {(index) => (
            <ValueField
              id={`${id}.${index}`}
              name=""
              field={field.of}
              filled={list[index]!}
              onChange={(value) => onChange(replaced(list, index, value))}
              info={info}
            />
          )}
        </Items>,
      );
    case "pairs": {
      const pair = [
        { name: "key", about: "", field: field.key },
        { name: "value", about: "", field: field.value },
      ];
      return several(
        <Items
          name={name}
          count={list.length}
          onAdd={() => onChange([...list, pair.map(({ field }) => blank(field))])}
          onRemove={(at) => onChange(list.filter((_, index) => index !== at))}
        >
          {(index) => (
            <ValueFields
              id={`${id}.${index}`}
              parts={pair}
              filled={list[index] as Filled[]}
              onChange={(value) => onChange(replaced(list, index, value))}
              info={info}
            />
          )}
        </Items>,
      );
    }
    case "group":
      return several(
        <ValueFields id={id} parts={field.parts} filled={list} onChange={onChange} info={info} />,
      );
    case "variant": {
      const [chosen = "", ...values] = list;
      const one = field.cases.find(({ name }) => name === chosen);
      const choose = (name: string) => {
        const parts = field.cases.find((one) => one.name === name)?.parts ?? [];
        onChange([name, ...parts.map(({ field }) => blank(field))]);
      };
      return (
        <div className="field">
          {single(
            pick(
              field.cases.map(({ name }) => name),
              String(chosen),
              choose,
            ),
          )}
          {one && one.parts.length > 0 && (
            <div className="inner">
              {one.parts.map((part, index) => (
                <ValueField
                  key={`${chosen as string} ${index}`}
                  {...part}
                  id={`${id}.${index + 1}`}
                  filled={values[index] ?? blank(part.field)}
                  onChange={(value) => onChange([chosen, ...replaced(values, index, value)])}
                  info={info}
                />
              ))}
            </div>
          )}
        </div>
      );
    }
    case "unsupported":
      return single(
        <p id={id} tabIndex={-1} className="soft">
          This can't be filled in here: {field.why}.
        </p>,
      );
  }
}

function About({ id, children }: { id: string; children: string }) {
  if (!children) return null;
  return (
    <p className="small soft" id={`${id}-about`}>
      {children}
    </p>
  );
}

function numberNote(type: string): string {
  if (canBeMoney(type)) {
    return "If this is money, name the asset as well, such as 400 XLM. A number alone counts its smallest unit.";
  }
  return type === "timepoint" ? "In seconds since 1970" : type === "duration" ? "In seconds" : "";
}

interface ItemsProps {
  name: string;
  count: number;
  onAdd: () => void;
  onRemove: (index: number) => void;
  children: (index: number) => ReactNode;
}

function Items({ name, count, onAdd, onRemove, children }: ItemsProps) {
  return (
    <>
      {Array.from({ length: count }, (_, index) => (
        <div className="entry" key={index}>
          {children(index)}
          <button type="button" className="link small soft" onClick={() => onRemove(index)}>
            Remove
            <span className="hidden">
              {" "}
              number {index + 1} of {name}
            </span>
          </button>
        </div>
      ))}
      <button type="button" className="link" onClick={onAdd}>
        {count === 0 ? "Add one" : "Add another"}
        <span className="hidden"> to {name}</span>
      </button>
    </>
  );
}

const OTHER = "other";

interface AddressPickProps {
  box: { id: string; className: string };
  value: string;
  onChange: (value: string) => void;
  known: ReadonlyMap<string, string>;
}

/** The addresses that the vault knows by name, and a box for any other. */
function AddressPick({ box, value, onChange, known }: AddressPickProps) {
  const [other, setOther] = useState(value !== "" && !known.has(value));
  const { id, ...looks } = box;
  return (
    <>
      <select
        {...looks}
        {...(other ? { "aria-label": "Which address" } : { id })}
        value={other ? OTHER : value}
        onChange={({ target }) => {
          setOther(target.value === OTHER);
          onChange(target.value === OTHER ? "" : target.value);
        }}
      >
        <option value="">Pick one</option>
        {[...known].map(([address, name]) => (
          <option key={address} value={address}>
            {name}, {short(address)}
          </option>
        ))}
        <option value={OTHER}>Another address</option>
      </select>
      {other && (
        <input
          {...box}
          className={`${box.className} mono`}
          autoComplete="off"
          spellCheck={false}
          placeholder="G… or C…"
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </>
  );
}
