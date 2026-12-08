import React, { useState } from 'react';
import { KeyRound, Copy, Check, MessageSquare, X, ShieldAlert } from 'lucide-react';
import styles from './ModalLinkSenha.module.css';

const ModalLinkSenha = ({ isOpen, onClose, dadosUsuario, linkGerado }) => {
  const [copiado, setCopiado] = useState(false);

  if (!isOpen) return null;

  const urlCompleta = linkGerado?.startsWith('http') 
    ? linkGerado 
    : `${window.location.origin}${linkGerado}`;

  const handleCopiar = async () => {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(urlCompleta);
      } else {
        const input = document.getElementById('inputLinkSenha');
        if (input) {
          input.select();
          document.execCommand('copy');
        }
      }
      setCopiado(true);
      setTimeout(() => setCopiado(false), 3000);
    } catch (err) {
      console.error('Erro ao copiar link:', err);
    }
  };

  const handleCompartilharWhatsapp = () => {
    const nome = dadosUsuario?.nome || 'Colaborador';
    const texto = encodeURIComponent(
      `Olá ${nome}, aqui está o seu link seguro para criar/atualizar a sua senha no sistema YamaService:\n\n${urlCompleta}\n\n*Atenção:* Este link é de uso único (expira após ser utilizado) e tem validade de 24 horas.`
    );
    window.open(`https://api.whatsapp.com/send?text=${texto}`, '_blank');
  };

  const getIniciais = (name) => {
    if (!name) return 'U';
    const partes = name.split(' ');
    if (partes.length >= 2) return (partes[0][0] + partes[partes.length - 1][0]).toUpperCase();
    return name.substring(0, 2).toUpperCase();
  };

  return (
    <div className={styles.overlay} onClick={onClose}>
      <div className={styles.modal} onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div className={styles.header}>
          <div className={styles.headerLeft}>
            <div className={styles.iconWrapper}>
              <KeyRound size={22} />
            </div>
            <div>
              <h3 className={styles.titulo}>Link para Definir Senha</h3>
              <p className={styles.subtitulo}>Compartilhe com o colaborador para ele criar sua própria senha</p>
            </div>
          </div>
          <button type="button" className={styles.fecharBtn} onClick={onClose} title="Fechar">
            <X size={20} />
          </button>
        </div>

        {/* Body */}
        <div className={styles.body}>
          <div className={styles.usuarioCard}>
            <div className={styles.avatar}>
              {getIniciais(dadosUsuario?.nome)}
            </div>
            <div className={styles.usuarioInfo}>
              <span className={styles.usuarioNome}>{dadosUsuario?.nome || 'Colaborador'}</span>
              <span className={styles.usuarioLogin}>@{dadosUsuario?.username || 'login'}</span>
            </div>
          </div>

          <div className={styles.avisoBox}>
            Envie este link para que o próprio colaborador crie a sua senha com total privacidade. 
            Você não precisará digitar nem saber a senha dele. O link é de <strong>uso único</strong> (é invalidado assim que a nova senha for salva) e expira automaticamente em 24 horas.
          </div>

          <div className={styles.inputGroup}>
            <label className={styles.label}>Link Seguro Gerado:</label>
            <div className={styles.linkBox}>
              <input
                id="inputLinkSenha"
                type="text"
                readOnly
                value={urlCompleta}
                className={styles.linkInput}
                onClick={(e) => e.target.select()}
              />
              <button
                type="button"
                className={`${styles.btnCopiar} ${copiado ? styles.btnCopiarSucesso : ''}`}
                onClick={handleCopiar}
              >
                {copiado ? (
                  <>
                    <Check size={16} />
                    <span>Copiado!</span>
                  </>
                ) : (
                  <>
                    <Copy size={16} />
                    <span>Copiar Link</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Footer de Ações */}
          <div className={styles.footerAcoes}>
            <button
              type="button"
              className={styles.btnWhatsapp}
              onClick={handleCompartilharWhatsapp}
              title="Compartilhar link diretamente via WhatsApp"
            >
              <MessageSquare size={16} />
              <span>Enviar via WhatsApp</span>
            </button>

            <button type="button" className={styles.btnFechar} onClick={onClose}>
              Concluir
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ModalLinkSenha;

