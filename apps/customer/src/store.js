import { configureStore, createSlice } from "@reduxjs/toolkit";

const appSlice = createSlice({
  name: "app",
  initialState: { menuOpen: false, user: null, authReady: false, authError: null },
  reducers: {
    toggleMenu(state) {
      state.menuOpen = !state.menuOpen;
    },
    closeMenu(state) {
      state.menuOpen = false;
    },
    setAuthUser(state, action) {
      state.user = action.payload;
      state.authReady = true;
      state.authError = null;
    },
    clearAuth(state) {
      state.user = null;
      state.authReady = true;
      state.authError = null;
    },
    setAuthError(state, action) {
      state.user = null;
      state.authReady = true;
      state.authError = action.payload;
    },
  },
});

export const { toggleMenu, closeMenu, setAuthUser, clearAuth, setAuthError } = appSlice.actions;
export const store = configureStore({ reducer: { app: appSlice.reducer } });
