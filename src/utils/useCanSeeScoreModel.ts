import { useAuth } from "../context/AuthContext";

/** The score model (current / old) is shown only to admins and the super admin; everyone else
 * just uses the current model. */
export function useCanSeeScoreModel() {
  const { user } = useAuth();
  return Boolean(user?.is_admin || user?.role === "subadmin");
}
