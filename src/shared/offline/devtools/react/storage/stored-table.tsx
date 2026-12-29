import type { Command } from '../../../commands/command';
import { formatDateTime } from '../presentation/format';
import { storedLane } from '../presentation/storage-text';

type Props = {
  commands: readonly Command[];
  order: 'fifo' | 'lanes';
};

/** Stored records as read, without payloads. */
export function StoredTable({ commands, order }: Props) {
  return (
    <div className="oq:overflow-x-auto oq:rounded-[10px] oq:border oq:border-line">
      <table className="oq:w-full oq:min-w-[520px] oq:border-collapse oq:text-[12.5px]">
        <thead>
          <tr className="oq:bg-surface oq:text-left oq:text-muted">
            {[
              '#',
              'Tipo',
              'Faixa',
              'Status gravado',
              'Tentativas',
              'Gravado em',
            ].map((title) => (
              <th
                key={title}
                scope="col"
                className="oq:border-b oq:border-[#222A35] oq:px-3 oq:py-2 oq:font-medium"
              >
                {title}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {commands.map((command) => (
            <tr
              key={command.id}
              className="oq:border-b oq:border-[#222A35] oq:last:border-b-0"
            >
              <td className="oq:px-3 oq:py-2 oq:font-mono oq:text-muted">
                {command.sequence}
              </td>
              <td className="oq:px-3 oq:py-2 oq:font-mono">{command.type}</td>
              <td
                className={`oq:px-3 oq:py-2 oq:font-mono ${command.lane ? '' : 'oq:text-muted'}`}
              >
                {storedLane(command.lane, order)}
              </td>
              <td
                className={`oq:px-3 oq:py-2 ${command.status === 'failed' ? 'oq:text-failed' : ''}`}
              >
                {command.status}
              </td>
              <td className="oq:px-3 oq:py-2">{command.attempts}</td>
              <td className="oq:px-3 oq:py-2 oq:text-soft">
                {formatDateTime(command.createdAt)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
