import React from 'react';
import { LogOut } from 'lucide-react';
import styles from './BotaoSair.module.css';

const BotaoSair = ({ isCollapsed = false, inline = false, variant = 'default', className = '', iconSize = 18 }) => {
  const handleLogout = () => {
    if (window.confirm('Tem certeza que deseja sair do sistema?')) {
      localStorage.removeItem('almoxarifado_user');
      localStorage.removeItem('almoxarifado_token');
      window.location.reload();
    }
  };

  const variantClass = variant === 'executive' ? styles.executive : '';

  return (
    <button
      className={`${styles.btnSair} ${isCollapsed ? styles.collapsed : ''} ${inline ? styles.inline : ''} ${variantClass} ${className}`.trim()}
      onClick={handleLogout}
      title="Sair do Sistema"
    >
      <LogOut size={iconSize} className={styles.icon} />
      {!isCollapsed && <span>Sair</span>}
    </button>
  );
};

export default BotaoSair;
