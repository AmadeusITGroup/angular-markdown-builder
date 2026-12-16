import { BuilderContext, BuilderOutput, createBuilder } from '@angular-devkit/architect';
import { Observable } from 'rxjs';
import { createWatcher } from './watch-manager';

export const createWatchBuilder = <Options extends { watch?: boolean }>(
  fn: (options: Options, context: BuilderContext) => () => void
) =>
  createBuilder(
    (options: Options, context: BuilderContext): Observable<BuilderOutput> =>
      new Observable<BuilderOutput>((observer) => {
        const watch = !!options.watch;
        const processFn = fn(options, context);
        const watcher = createWatcher(watch, () => {
          context.reportRunning();
          try {
            processFn();
            observer.next({ success: true });
          } catch (error) {
            const message = `${(error as any).message ?? error}`;
            if (watch) {
              // the Angular CLI only displays the error of a failed result when the builder completes
              context.logger.error(message);
            }
            observer.next({ success: false, error: message });
          }
        });
        watcher.run();
        if (!watch) {
          observer.complete();
        }
        return () => watcher.close();
      })
  );
