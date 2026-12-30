import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';

/** A button that changes something: it waits its turn, and with no connection it is off and says why (design/states.md). */
export const Action = ({ look, onClick, busy, offline, problem, children }: { look: string; onClick: () => void; busy: boolean; offline: boolean; problem?: string | null; children: ReactNode }) => (
  <>
    <button type="button" className={`btn block ${look}`} disabled={busy || offline} onClick={onClick}>{children}</button>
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
