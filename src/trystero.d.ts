declare module 'trystero/mqtt' {
  export interface TrysteroConfig {
    appId: string;
    password?: string;
    relayUrls?: string[];
    rtcConfig?: RTCConfiguration;
    turnConfig?: RTCIceServer[];
    maxUsers?: number;
  }

  export interface TrysteroRoom {
    makeAction: <T = unknown>(type: string) => [
      (data: T, targets?: string | string[]) => Promise<void>,
      (handler: (data: T, peerId: string) => void) => void,
    ];
    leave: () => void;
    getPeers: () => Record<string, RTCPeerConnection>;
    onPeerJoin: (handler: (peerId: string) => void) => void;
    onPeerLeave: (handler: (peerId: string) => void) => void;
  }

  export function joinRoom(config: TrysteroConfig, roomId: string): TrysteroRoom;
  export const selfId: string;
}
