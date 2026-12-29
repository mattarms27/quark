const remote = require('@electron/remote');

const SHOT_TIMES = [2000, 7000, 12000];
const DEADLINE = 15000;
const WIDTH = 640;
const HEIGHT = 480;

// Takes three photos in the first 15 seconds, and is only on until then. The photos
// are kept in memory.
module.exports = class Camera {
  // Asks macOS for permission. It shows a prompt the first time, and remembers the
  // answer. On other systems, this resolves with true.
  static async requestAccess() {
    if (process.platform !== 'darwin') return true;
    return remote.systemPreferences.askForMediaAccess('camera');
  }

  start() {
    this.photos = SHOT_TIMES.map(() => null);
    this.startTime = Date.now();
    this.isStopped = false;
    this.failed = false;

    const ready = this.open();
    this.timers = SHOT_TIMES.map((time, index) =>
      setTimeout(async () => {
        await ready;
        this.takePhoto(index);
        if (index === SHOT_TIMES.length - 1) this.close();
      }, time),
    );
    return ready;
  }

  async open() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 960 } },
      });
      this.stream = stream;
      // Escape can be faster than the camera.
      if (this.isStopped) return this.close();

      this.video = document.createElement('video');
      this.video.muted = true;
      this.video.srcObject = stream;
      await this.video.play();
    } catch (error) {
      if (this.isStopped) return;
      console.warn('The camera could not be used:', error.message);
      this.failed = true;
      this.close();
    }
  }

  takePhoto(index) {
    const time = Date.now() - this.startTime;
    if (this.isStopped || !this.video || time > DEADLINE) return;

    const { videoWidth, videoHeight } = this.video;
    if (!videoWidth) return;

    const canvas = document.createElement('canvas');
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    const scale = Math.max(WIDTH / videoWidth, HEIGHT / videoHeight);
    const width = videoWidth * scale;
    const height = videoHeight * scale;
    canvas
      .getContext('2d')
      .drawImage(
        this.video,
        (WIDTH - width) / 2,
        (HEIGHT - height) / 2,
        width,
        height,
      );
    this.photos[index] = { image: canvas, time };
  }

  // Turns the camera off and returns the photos, with null for the missing ones.
  stop() {
    this.isStopped = true;
    this.timers.forEach(clearTimeout);
    this.close();
    return this.photos;
  }

  close() {
    if (this.stream) this.stream.getTracks().forEach((track) => track.stop());
    if (this.video) this.video.srcObject = null;
    this.stream = null;
    this.video = null;
  }
};
