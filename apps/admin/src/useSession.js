import { useEffect } from "react";
import { useDispatch } from "react-redux";
import { apiClient } from "./apiClient.js";
import { clearAuth, setAuthError, setAuthUser } from "./store.js";

export function useSession() {
  const dispatch = useDispatch();

  useEffect(() => {
    let active = true;
    apiClient
      .get("/auth/me")
      .then(({ data }) => {
        if (active) dispatch(setAuthUser(data.data.user));
      })
      .catch((error) => {
        if (!active) return;
        if (error.response?.status === 401) {
          dispatch(clearAuth());
          return;
        }
        dispatch(
          setAuthError(
            error.response?.data?.message ?? "Could not verify your session. Check your connection and retry.",
          ),
        );
      });
    return () => {
      active = false;
    };
  }, [dispatch]);
}
