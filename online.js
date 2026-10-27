// Online connections between devices, using PeerJS (WebRTC).
// The host's browser runs the real game; everyone else connects to it
// directly with a room code. PeerJS's free public server only helps the
// devices find each other; game messages go straight between browsers.

(function (root) {
  'use strict';

  const PREFIX = 'goblins-room-';
  const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // no I or O, they look like 1 and 0

  function available() {
    return typeof root.Peer === 'function';
  }

  function makeCode() {
    let code = '';
    for (let i = 0; i < 4; i++) code += LETTERS[Math.floor(Math.random() * LETTERS.length)];
    return code;
  }

  function friendly(err) {
    switch (err && err.type) {
      case 'peer-unavailable': return 'No game found with that code. Check the code, and that the host still has the game open.';
      case 'network':
      case 'server-error':
      case 'socket-error':
      case 'socket-closed': return 'Could not reach the game server. Check your internet connection.';
      case 'browser-incompatible': return 'This browser does not support online play.';
      default: return 'Connection problem' + (err && err.type ? ` (${err.type})` : '') + '.';
    }
  }

  // Keep the link to PeerJS's matchmaking server alive if it drops.
  function keepAlive(peer) {
    peer.on('disconnected', () => { if (!peer.destroyed) peer.reconnect(); });
  }

  // Open a room. handlers: onReady(code), onData(conn, msg), onDisconnect(conn), onError(message)
  function host(handlers) {
    let peer;
    let tries = 0;
    function attempt() {
      const code = makeCode();
      peer = new root.Peer(PREFIX + code);
      keepAlive(peer);
      peer.on('open', () => handlers.onReady(code));
      peer.on('connection', (conn) => {
        conn.on('data', (msg) => handlers.onData(conn, msg));
        conn.on('close', () => handlers.onDisconnect(conn));
        conn.on('error', () => handlers.onDisconnect(conn));
      });
      peer.on('error', (err) => {
        if (err.type === 'unavailable-id' && tries++ < 5) {
          peer.destroy();
          attempt(); // that code is taken, try another
        } else {
          handlers.onError(friendly(err));
        }
      });
    }
    attempt();
    return { close: () => peer && peer.destroy() };
  }

  // Join a room. handlers: onOpen(), onData(msg), onClose(), onError(message)
  function join(code, handlers) {
    const peer = new root.Peer();
    let conn = null;
    keepAlive(peer);
    peer.on('open', () => {
      conn = peer.connect(PREFIX + code.toUpperCase(), { reliable: true });
      conn.on('open', handlers.onOpen);
      conn.on('data', handlers.onData);
      conn.on('close', handlers.onClose);
    });
    peer.on('error', (err) => handlers.onError(friendly(err)));
    return {
      send: (msg) => { if (conn && conn.open) conn.send(msg); },
      close: () => peer.destroy(),
    };
  }

  root.Net = { available, host, join };
})(window);
