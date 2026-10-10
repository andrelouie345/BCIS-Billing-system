/// <reference types="vite/client" />

import { BcisApiBridge } from '../../preload/index';

declare global {
  interface Window {
    bcisApi?: BcisApiBridge;
  }
}
