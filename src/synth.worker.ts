// 背景計算巨響，免得充電時掉格
import * as synth from './synth';
export type Voice = Exclude<keyof typeof synth, 'RATE'>;
export type Args = (string | number)[];
export const render = (fn: Voice, args: Args) => (synth[fn] as (...a: Args) => synth.Stereo)(...args);
if (typeof document === 'undefined' && typeof self !== 'undefined') self.onmessage = (e: MessageEvent<{ key: string; fn: Voice; args: Args }>) => {
  const [l, r] = render(e.data.fn, e.data.args);
  (self as unknown as Worker).postMessage({ key: e.data.key, l, r }, [l.buffer, r.buffer]);
};
