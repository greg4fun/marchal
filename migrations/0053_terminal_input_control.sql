-- Control-signal channel for the off-LAN terminal relay. In addition to typed
-- text, the browser can now queue a control action (e.g. Ctrl+C to interrupt the
-- running task, or terminate to kill the session). The fleet agent drains these
-- the same way it drains text input and applies them via tmux send-keys / kill-session.
ALTER TABLE terminal_input ADD COLUMN control TEXT;
