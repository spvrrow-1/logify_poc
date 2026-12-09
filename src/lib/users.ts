// How long a newly self-provisioned account counts as "new" in the admin UI.
// Accounts now appear without anyone creating them, so the People page needs a
// way to show an admin who turned up recently.
export const NEW_USER_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
