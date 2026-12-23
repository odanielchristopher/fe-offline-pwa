import type { EngineInspection } from '../../engine/inspection';

import { Icon, Logo } from './icons';

type Props = {
  inspection: EngineInspection;
  canPause: boolean;
  titleId: string;
  onPause: (paused: boolean) => void;
  onSync: () => void;
  onClose: () => void;
};

/** Title, real connectivity, sync activity, pause and manual sync. */
export function StatusHeader({
  inspection,
  canPause,
  titleId,
  onPause,
  onSync,
  onClose,
}: Props) {
  const online = inspection.connectivity === 'online';
  const sync = inspection.isSyncing
    ? 'Sincronizando…'
    : inspection.paused
      ? 'Envios pausados'
      : 'Ociosa';
  return (
    <>
      <header className="oq:flex oq:items-center oq:gap-3 oq:border-b oq:border-line oq:px-5 oq:py-3.5 oq:@max-[479px]:px-4">
        <Logo size={30} />
        <div className="oq:flex oq:min-w-0 oq:flex-col">
          <h2
            id={titleId}
            className="oq:text-[15px] oq:font-semibold oq:tracking-tight"
          >
            Offline Query{' '}
            <span className="oq:font-medium oq:text-muted">DevTools</span>
          </h2>
          <span className="oq:text-xs oq:text-muted oq:@max-[479px]:hidden">
            Inspetor do motor de comandos
          </span>
        </div>
        <div className="oq:ml-auto oq:flex oq:gap-1.5 oq:@max-[599px]:hidden">
          <span className="oq:rounded-full oq:border oq:border-line-strong oq:px-2.5 oq:py-0.5 oq:text-xs oq:text-soft">
            Sincronização{' '}
            {inspection.mode === 'manual' ? 'manual' : 'automática'}
          </span>
          <span className="oq:rounded-full oq:border oq:border-line-strong oq:px-2.5 oq:py-0.5 oq:text-xs oq:text-soft">
            {inspection.order === 'fifo' ? 'FIFO global' : 'FIFO por faixa'}
          </span>
          {inspection.owner !== undefined && (
            <span
              title="Dono da fila: só os comandos dele aparecem e são enviados"
              className="oq:max-w-40 oq:truncate oq:rounded-full oq:border oq:border-line-strong oq:px-2.5 oq:py-0.5 oq:text-xs oq:text-soft"
            >
              {inspection.owner === null
                ? 'Sem dono'
                : `Dono: ${inspection.owner}`}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar"
          className="oq:grid oq:size-9 oq:shrink-0 oq:place-items-center oq:rounded-lg oq:border oq:border-line-strong oq:text-soft oq:@max-[599px]:ml-auto oq:pointer-coarse:size-11"
        >
          <Icon name="close" size={16} />
        </button>
      </header>

      <div
        role="status"
        aria-label="Estado do motor"
        className="oq:flex oq:flex-wrap oq:items-center oq:gap-x-5 oq:gap-y-2 oq:border-b oq:border-line oq:bg-band oq:px-5 oq:py-3 oq:@max-[479px]:px-4"
      >
        <div className="oq:flex oq:items-center oq:gap-2.5">
          <span
            className={`oq:size-2 oq:rounded-full ${online ? 'oq:bg-ready oq:shadow-[0_0_0_3px_rgb(74_222_128/0.18)]' : 'oq:bg-failed'}`}
          />
          <div>
            <div className="oq:text-[11px] oq:uppercase oq:tracking-wider oq:text-muted">
              Conexão real
            </div>
            <div className="oq:font-medium">
              {online ? 'Online' : 'Offline'}
            </div>
          </div>
        </div>
        <div className="oq:flex oq:items-center oq:gap-2.5">
          <span
            className={
              inspection.isSyncing ? 'oq:text-sending' : 'oq:text-muted'
            }
          >
            <Icon name="sync" size={16} spin={inspection.isSyncing} />
          </span>
          <div>
            <div className="oq:text-[11px] oq:uppercase oq:tracking-wider oq:text-muted">
              Sincronização
            </div>
            <div className="oq:font-medium">{sync}</div>
          </div>
        </div>
        <div className="oq:ml-auto oq:flex oq:items-center oq:gap-2.5 oq:@max-[479px]:ml-0 oq:@max-[479px]:w-full">
          {canPause && (
            <button
              type="button"
              role="switch"
              aria-checked={inspection.paused}
              onClick={() => onPause(!inspection.paused)}
              className={`oq:flex oq:h-9 oq:items-center oq:gap-2 oq:rounded-lg oq:border oq:px-3 oq:pointer-coarse:h-11 oq:@max-[479px]:flex-1 ${inspection.paused ? 'oq:border-paused/55' : 'oq:border-line-strong'}`}
            >
              <span
                className={`oq:relative oq:h-[18px] oq:w-[30px] oq:shrink-0 oq:rounded-full ${inspection.paused ? 'oq:bg-paused' : 'oq:bg-[#2A3240]'}`}
              >
                <span
                  className={`oq:absolute oq:top-0.5 oq:size-3.5 oq:rounded-full oq:bg-white oq:transition-[left] ${inspection.paused ? 'oq:left-3.5' : 'oq:left-0.5'}`}
                />
              </span>
              Pausar envios
            </button>
          )}
          {inspection.mode === 'manual' && (
            <button
              type="button"
              onClick={onSync}
              disabled={inspection.isSyncing}
              className="oq:flex oq:h-9 oq:items-center oq:justify-center oq:gap-2 oq:rounded-lg oq:bg-mint oq:px-3.5 oq:font-semibold oq:text-on-mint oq:disabled:opacity-60 oq:pointer-coarse:h-11 oq:@max-[479px]:flex-1"
            >
              <Icon name="send" size={15} stroke={2.2} />
              Sincronizar agora
            </button>
          )}
        </div>
      </div>

      {inspection.paused && (
        <div
          role="status"
          className="oq:flex oq:items-center oq:gap-3 oq:border-b oq:border-paused/40 oq:bg-[repeating-linear-gradient(135deg,rgb(253_186_116/0.16)_0_10px,rgb(253_186_116/0.07)_10px_20px)] oq:px-5 oq:py-2.5 oq:text-[#FDE1C2] oq:@max-[479px]:px-4"
        >
          <span className="oq:text-paused">
            <Icon name="paused" size={16} />
          </span>
          <span className="oq:flex-1">
            <strong className="oq:text-paused">Envios pausados.</strong> O motor
            não inicia novos envios. A conexão real segue disponível para
            consultas e para o resto da aplicação.
          </span>
          <button
            type="button"
            onClick={() => onPause(false)}
            className="oq:h-[30px] oq:shrink-0 oq:rounded-md oq:border oq:border-paused/50 oq:px-3 oq:text-paused oq:pointer-coarse:h-11"
          >
            Retomar envios
          </button>
        </div>
      )}
    </>
  );
}
