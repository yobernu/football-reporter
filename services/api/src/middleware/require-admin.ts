import { ForbiddenError, UnauthorizedError } from "@football-reporter/core";
import type { AuthInstance } from "../auth";

export interface AuthenticatedAdmin {
  id: string;
  email: string;
  name: string;
  role: string;
}

export async function requireAdminSession(
  auth: AuthInstance,
  headers: Headers,
): Promise<AuthenticatedAdmin> {
  const session = await auth.api.getSession({ headers });
  if (!session?.user) {
    throw new UnauthorizedError("Administrator authentication required");
  }

  const user = session.user as {
    id: string;
    email: string;
    name: string;
    role?: string;
    isActive?: boolean;
  };

  if (user.isActive === false) {
    throw new ForbiddenError("Administrator account is deactivated");
  }
  if ((user.role ?? "admin") !== "admin") {
    throw new ForbiddenError("Administrator role required");
  }

  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role ?? "admin",
  };
}
