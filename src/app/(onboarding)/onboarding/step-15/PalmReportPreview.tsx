import Image from "next/image";
import { ArrowLeft, Brain, Heart, Sun } from "lucide-react";
import { motion } from "framer-motion";
import { useOnboardingRouter } from "@/components/onboarding/OnboardingExperience";

const topics = [
  { icon: Heart, line: "Heart line", detail: "Love and relationships", color: "#ff7696" },
  { icon: Brain, line: "Head line", detail: "How you make decisions", color: "#bba1ff" },
  { icon: Sun, line: "Life line", detail: "Your energy and vitality", color: "#f5c47e" },
];

function CelestialBackdrop() {
  return (
    <svg viewBox="0 0 400 334" aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full">
      <defs>
        <radialGradient id="report-light">
          <stop stopColor="#ee5877" stopOpacity=".55" />
          <stop offset=".6" stopColor="#932548" stopOpacity=".36" />
          <stop offset="1" stopColor="#621633" stopOpacity="0" />
        </radialGradient>
        <path id="report-star" d="M0-11Q1-1 8 0Q1 1 0 11Q-1 1-8 0Q-1-1 0-11" />
      </defs>
      <ellipse cx="200" cy="165" rx="224" ry="167" fill="url(#report-light)" />
      <g fill="none" stroke="#e7a47b" strokeWidth=".7">
        <circle cx="200" cy="165" r="139" opacity=".3" />
        <circle cx="200" cy="165" r="151" strokeDasharray="1 7" opacity=".55" />
        <ellipse cx="200" cy="165" rx="182" ry="69" transform="rotate(-23 200 165)" opacity=".42" />
      </g>
      <g fill="#ffdb9a">
        {[[74,96,1],[310,62,.65],[349,188,1],[60,236,.45],[119,286,.85],[304,254,.55],[29,163,.42],[275,35,.4]].map(([x,y,s])=>(
          <use key={x} href="#report-star" transform={`translate(${x} ${y}) scale(${s})`} />
        ))}
        {[[112,47],[50,170],[36,205],[101,121],[329,105],[364,151],[318,218],[83,243],[287,288],[153,22],[62,183],[93,73],[78,202],[342,142],[313,78],[118,265],[248,309]].map(([x,y])=>(
          <circle key={x} cx={x} cy={y} r={x%3===0 ? 1.8 : 1} />
        ))}
      </g>
    </svg>
  );
}

export function PalmReportPreview() {
  const router = useOnboardingRouter();

  return (
    <>
      <button
        type="button"
        aria-label="Back"
        onClick={() => router.back()}
        className="mx-2 my-3 self-start p-2 text-foreground/70 hover:text-foreground"
      >
        <ArrowLeft className="size-5" />
      </button>
      <div className="flex flex-1 flex-col justify-center pb-4">
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45 }}
          className="relative flex h-[clamp(154px,100dvh_-_472px,372px)] items-center justify-center"
        >
          <CelestialBackdrop />
          <Image
            src="/logo.webp"
            alt="AstroRekha"
            width={224}
            height={224}
            unoptimized
            priority
            className="relative h-auto max-h-[68%] w-[56%] max-w-56 object-contain"
          />
        </motion.div>
        <h1 className="mt-2 text-center text-[30px] font-bold leading-tight"
          style={{ fontFamily: "var(--font-cormorant, Georgia, serif)" }}>
          Inside your report
        </h1>
        <dl className="mx-auto mt-3 w-full max-w-sm divide-y divide-white/10 px-6">
          {topics.map(({icon: Icon, line, detail, color}) => (
            <div key={line} className="relative py-3 pl-[52px] [@media(max-height:680px)]:py-2">
              <dt className="font-semibold leading-5">
                <span aria-hidden="true" className="absolute left-0 top-1/2 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-full"
                  style={{ color, backgroundColor: color + "18" }}>
                  <Icon size={21} strokeWidth={1.7} />
                </span>
                {line}
              </dt>
              <dd className="mt-1 text-sm leading-5 text-zinc-400">{detail}</dd>
            </div>
          ))}
        </dl>
      </div>
    </>
  );
}
