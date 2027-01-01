import Image from "next/image";

export function SkippedPalmReportPreview() {
  return (
    <div className="relative flex h-full w-full items-center justify-center">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -inset-5 bg-[radial-gradient(ellipse_58%_50%_at_49%_52%,rgba(133,86,210,0.36),rgba(87,51,142,0.18)_48%,transparent_93%),radial-gradient(ellipse_48%_32%_at_54%_77%,rgba(225,29,72,0.13),transparent_96%)]"
      />
      <Image
        src="/skipped-palm-report-preview.webp"
        alt="Example Palm Reading report with blurred details"
        width={624}
        height={882}
        unoptimized
        className="relative h-[79%] w-auto max-w-[72%] -rotate-6 rounded-[10px] border border-violet-300/60 object-contain drop-shadow-[0_10px_20px_rgba(0,0,0,0.65)]"
      />
    </div>
  );
}
