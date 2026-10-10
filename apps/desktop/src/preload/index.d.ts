import { BcisApiBridge } from './index';

declare global {
  interface Window {
    bcisApi: BcisApiBridge;
  }
}
