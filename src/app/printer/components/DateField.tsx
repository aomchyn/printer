"use client";

import { forwardRef } from "react";

type Props = {
  value: string; // YYYY-MM-DD
  onChange: (value: string) => void;
  onBlur?: () => void;
  readOnly?: boolean;
  disabled?: boolean;
  className?: string;
};

const toDisplay = (value: string) =>
  value ? value.slice(0, 10).split("-").reverse().join("/") : "";

const DateField = forwardRef<HTMLInputElement, Props>(function DateField(
  { value, onChange, onBlur, readOnly, disabled, className },
  ref,
) {
  const locked = readOnly || disabled;

  return (
    <div className="relative">
      {/* ช่องที่ผู้ใช้เห็น: รูปแบบเดียวกันทุกเครื่อง */}
      <input
        type="text"
        value={toDisplay(value)}
        placeholder="วว/ดด/ปปปป"
        readOnly
        tabIndex={-1}
        aria-hidden="true"
        className={className}
      />
      {/* ช่องโปร่งใสซ้อนทับ: ใช้เปิดปฏิทินอย่างเดียว */}
      <input
        ref={ref}
        type="date"
        value={value.slice(0, 10)}
        disabled={locked}
        onChange={(event) => onChange(event.target.value)}
        onBlur={onBlur}
        onClick={(event) => {
          try {
            event.currentTarget.showPicker();
          } catch {
            // เบราว์เซอร์เก่า: ใช้พฤติกรรมปกติ
          }
        }}
        onKeyDown={(event) => {
          if (event.key === "Tab" || event.key === "Escape") return;
          event.preventDefault();
          if (event.key === "Enter" || event.key === " ") {
            event.currentTarget.showPicker?.();
          }
        }}
        onPaste={(event) => event.preventDefault()}
        className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
      />
    </div>
  );
});

export default DateField;
