import type { User } from "@prisma/client";
import PortalShell from "./PortalShell";
import { COMPANY } from "@/lib/company";
import { isDemoMode } from "@/lib/demo";
export default function AppShell({ user, children }: { user: User; children: React.ReactNode }) {
  return <PortalShell user={{ firstName: user.firstName, lastName: user.lastName, role: user.role }} companyName={COMPANY.name} demo={isDemoMode()}>{children}</PortalShell>;
}
