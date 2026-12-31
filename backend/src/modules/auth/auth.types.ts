/** The authenticated caller, resolved from the database on every request. */
export interface AuthPrincipal {
  userId: string;
  businessId: string;
  branchId: string | null; // null = not restricted to one branch
  roleKey: string;
  name: string;
  email: string;
  permissions: ReadonlySet<string>;
}

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  businessId: string;
  branchId: string | null;
  role: string;
  permissions: string[];
}

export interface AuthSession {
  tokenType: 'Bearer';
  accessToken: string;
  expiresIn: number; // seconds
  refreshToken: string;
  refreshExpiresIn: number; // seconds
  user: UserProfile;
}

export interface RequestContext {
  ip?: string | undefined;
  userAgent?: string | undefined;
}
