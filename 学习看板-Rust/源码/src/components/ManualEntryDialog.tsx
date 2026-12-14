import { Modal } from './Dialogs';
import { ManualEntry } from './ManualEntry';
import type { StudySession, Subject } from '../types';

interface ManualEntryDialogProps {
  open: boolean;
  subjects: Subject[];
  sessions: StudySession[];
  defaultStart: string;
  onAdd: (input: {
    subjectId: string;
    startTs: number;
    endTs: number;
    note?: string;
  }) => Promise<boolean>;
  onNotify: (message: string) => void;
  onClose: () => void;
}

export function ManualEntryDialog({
  open,
  subjects,
  sessions,
  defaultStart,
  onAdd,
  onNotify,
  onClose,
}: ManualEntryDialogProps) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      labelledBy="manual-title"
      describedBy="manual-dialog-desc"
      className="modal-manual"
    >
      <p id="manual-dialog-desc" className="sr-only">
        补录一段遗漏的学习记录，可选择学习内容、开始时间和时长。
      </p>
      {open ? (
        <ManualEntry
          subjects={subjects}
          sessions={sessions}
          defaultStart={defaultStart}
          onAdd={onAdd}
          onNotify={onNotify}
          onClose={onClose}
        />
      ) : null}
    </Modal>
  );
}
