import Image from "next/image";
import { associazione } from "@/app/lib/associazione";

export default function LogoRta({ completo = false }: { completo?: boolean }) {
  return completo ? (
    <Image unoptimized src={associazione.logoRta} width={1077} height={1599}
      alt="ROMA R.T.A." className="mx-auto mb-2 h-28 w-auto object-contain" />
  ) : (
    <Image unoptimized src="/rta-192.png" width={40} height={40}
      alt="ROMA R.T.A." className="size-10 shrink-0 rounded-lg bg-white p-0.5" />
  );
}
