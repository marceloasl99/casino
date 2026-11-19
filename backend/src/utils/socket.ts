import { Server as SocketIOServer } from 'socket.io';

let ioInstance: SocketIOServer | null = null;

export function setIO(server: SocketIOServer): void {
  ioInstance = server;
}

export function getIO(): SocketIOServer | null {
  return ioInstance;
}
