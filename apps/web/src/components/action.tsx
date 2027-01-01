import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';

/** A button that changes something: a ring turns in it until the answer is here, and with no connection it is off and says why (design/states.md).
 * `off` is for what is not filled in yet: nothing is on its way then, so nothing turns. */
export const Action = ({ look, onClick, busy, off = false, offline, problem, children }: { look: string; onClick: () => void; busy: boolean; off?: boolean; offline: boolean; problem?: string | null; children: ReactNode }) => (
  <>
    <button type="button" className={`btn block ${look}`} disabled={busy || off || offline} aria-busy={busy || undefined} onClick={onClick}>{children}</button>
    <Reason offline={offline} problem={problem} />
  </>
);
export const Reason = ({ offline, problem }: { offline: boolean; problem?: string | null | undefined }) => (
  <>
    {offline && <p className="foot">Needs a connection.</p>}
    {problem && <p className="foot c-coral" role="alert">{problem}</p>}
  </>
);

/** The keyboard's own key at the end of a field: it closes the keyboard, and does what the button under the field does, while that button may be tapped. */
export const onEnter = (act?: (() => void) | false) => (e: KeyboardEvent<HTMLInputElement>): void => {
  if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
  e.currentTarget.blur();
  if (act) act();
};

interface Ask { title: string; body: string; yes: string; no: string; danger?: boolean }

/** The app's only kind of dialog: one question, asked once more before something that matters. */
export function Confirm({ ask, onYes, onNo }: { ask: Ask; onYes: () => void; onNo: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} className="ask" role="alertdialog" aria-labelledby="ask-title" aria-describedby="ask-body" onCancel={onNo}>
      <h2 id="ask-title">{ask.title}</h2>
      <p id="ask-body">{ask.body}</p>
      <div className="btn-row">
        <button type="button" className="btn outline" onClick={onNo}>{ask.no}</button>
        <button type="button" className={`btn ${ask.danger ? 'danger' : 'primary'}`} onClick={onYes}>{ask.yes}</button>
      </div>
    </dialog>
  );
}
