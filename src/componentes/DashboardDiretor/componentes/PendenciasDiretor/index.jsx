import React from 'react';
import { CheckCircle2, ShieldCheck } from 'lucide-react';
import styles from './PendenciasDiretor.module.css';
import CardAprovacao from '../CardAprovacao';

const PendenciasDiretor = ({ requisicoesAguardando, onAcao, fornecedores = [] }) => {
  if (requisicoesAguardando.length === 0) {
    return (
      <div className={styles.emptyState}>
        <div className={styles.emptyIconWrapper}>
          <ShieldCheck size={42} className={styles.emptyIcon} />
        </div>
        <h3 className={styles.emptyTitle}>Mesa Limpa • Sem Pendências</h3>
        <p className={styles.emptyDesc}>
          Não há requisições de compras ou Ordens de Serviço aguardando sua deliberação no momento.
        </p>
        <div className={styles.emptyBadge}>
          <CheckCircle2 size={14} />
          Todas as deliberações estão em dia
        </div>
      </div>
    );
  }

  return (
    <div className={styles.listaPendentes}>
      {requisicoesAguardando.map(req => (
        <CardAprovacao 
          key={req.codigo || req.id} 
          req={req} 
          onAcao={onAcao} 
          fornecedores={fornecedores} 
        />
      ))}
    </div>
  );
};

export default PendenciasDiretor;
