/** Maps an evidence or verification level onto its admin badge colours. */
export function verificationBadgeClass(status: string): string {
  switch (status) {
    case "official":
      return "bg-emerald-100 text-emerald-800";
    case "strong":
      return "bg-green-100 text-green-800";
    case "moderate":
      return "bg-amber-100 text-amber-800";
    case "conflicting":
      return "bg-red-100 text-red-800";
    default:
      return "bg-zinc-100 text-zinc-700";
  }
}
