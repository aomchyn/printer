export function fieldStateClass({
  required,
  filled,
  invalid,
  locked,
}: {
  required: boolean;
  filled: boolean;
  invalid: boolean;
  locked: boolean;
}): string {
  if (locked) {
    return "border-slate-300 bg-slate-100 text-slate-500";
  }
  if (invalid) {
    return "border-[#C8102E] bg-[#FCEAEC] text-slate-800";
  }
  if (filled) {
    return "border-[#00B398] bg-white text-slate-800";
  }
  if (required) {
    return "border-[#0057B8]/50 bg-[#F5F9FF] text-slate-800";
  }
  return "border-slate-300 bg-white text-slate-800";
}
