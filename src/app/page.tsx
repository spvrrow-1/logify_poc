import { redirect } from "next/navigation";
import { requireApprovedPageUser } from "@/lib/pageAuth";

export default async function Home() {
  const user = await requireApprovedPageUser();
  redirect(user.role === "admin" ? "/admin/timesheets" : "/timesheets");
}
