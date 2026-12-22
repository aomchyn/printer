export default function DigitBox({
  label,
  value,
  max,
  onChange,
}: {
  label: string;
  value: string;
  max: number;
  onChange: (value: string) => void;
}) {
  const pad = (n: number) => String(n).padStart(2, "0");

  const step = (diff: number) => {
    if (!value) return onChange(pad(diff > 0 ? 0 : max));
    onChange(pad((Number(value) + diff + max + 1) % (max + 1)));
  };

  const buttonStyle =
    "flex h-5 w-7 items-center justify-center rounded text-[9px] text-slate-400 hover:bg-[#EAF3FC] hover:text-[#0057B8]";

  return (
    <div className="flex items-center gap-1">
      <input
        type="text"
        inputMode="numeric"
        aria-label={label}
        placeholder="--"
        required
        value={value}
        onFocus={(e) => e.target.select()}
        onChange={(e) => {
          let digits = e.target.value.replace(/\D/g, "").slice(-2);
          if (Number(digits) > max) digits = digits.slice(-1);
          onChange(digits ? pad(Number(digits)) : "");
        }}
        onKeyDown={(e) => {
          if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
          e.preventDefault();
          step(e.key === "ArrowUp" ? 1 : -1);
        }}
        className="h-9 w-11 rounded-lg bg-[#F0F3F4] text-center text-[16px] font-bold tabular-nums text-[#00263A] focus:outline-none focus:ring-2 focus:ring-[#0057B8]"
      />
      <div className="flex flex-col">
        <button
          type="button"
          tabIndex={-1}
          aria-label={`เพิ่ม${label}`}
          onClick={() => step(1)}
          className={buttonStyle}
        >
          ▲
        </button>
        <button
          type="button"
          tabIndex={-1}
          aria-label={`ลด${label}`}
          onClick={() => step(-1)}
          className={buttonStyle}
        >
          ▼
        </button>
      </div>
    </div>
  );
}
