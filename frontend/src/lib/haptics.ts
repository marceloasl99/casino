/**
 * xCyber MatriX Casino - Web Haptic Feedback Engine
 * Provides subtle tactile feedback on touch-enabled devices (Android / Chrome / Firefox).
 */

class HapticsEngine {
  private enabled: boolean = true;

  public setEnabled(enabled: boolean) {
    this.enabled = enabled;
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  private vibrate(pattern: number | number[]) {
    if (!this.enabled || typeof window === 'undefined' || !('vibrate' in navigator)) {
      return;
    }
    try {
      navigator.vibrate(pattern);
    } catch {
      // Ignore vibration permissions/device restrictions
    }
  }

  /** Subtle micro-tick on selecting chips, toggles or menus */
  public chipSelect() {
    this.vibrate(10);
  }

  /** Soft card slide or spin step pulse */
  public cardDeal() {
    this.vibrate(15);
  }

  /** Safe tile decrypt in Matrix Mines */
  public mineSafe() {
    this.vibrate([12, 25, 15]);
  }

  /** Detonation on hitting mine in Matrix Mines */
  public mineHit() {
    this.vibrate([60, 40, 80]);
  }

  /** Standard game win pulse */
  public win() {
    this.vibrate([20, 30, 40]);
  }

  /** Big win / jackpot multi-pulse fanfare */
  public bigWin() {
    this.vibrate([30, 20, 30, 20, 50]);
  }

  /** Bailout / Cashout in Crash game */
  public cashout() {
    this.vibrate([25, 15, 35]);
  }

  /** Plinko peg collision bounce */
  public pegBounce() {
    this.vibrate(8);
  }
}

export const haptics = new HapticsEngine();
export default haptics;
