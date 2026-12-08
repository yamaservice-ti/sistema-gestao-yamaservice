import React, { useState, useEffect } from 'react';
import { Lock, Eye, EyeOff, CheckCircle2, AlertCircle, ArrowRight, UserCheck } from 'lucide-react';
import styles from './RedefinirSenhaScreen.module.css';
import logo from '../../assets/YAMASERVICE.jpeg';

const RedefinirSenhaScreen = () => {
  const [token, setToken] = useState('');
  const [loadingValidacao, setLoadingValidacao] = useState(true);
  const [dadosUsuario, setDadosUsuario] = useState(null);
  const [erroValidacao, setErroValidacao] = useState('');

  const [novaSenha, setNovaSenha] = useState('');
  const [confirmarSenha, setConfirmarSenha] = useState('');
  const [mostrarSenha, setMostrarSenha] = useState(false);
  const [mostrarConfirmar, setMostrarConfirmar] = useState(false);

  const [salvando, setSalvando] = useState(false);
  const [erroForm, setErroForm] = useState('');
  const [sucesso, setSucesso] = useState(false);

  useEffect(() => {
    // Extrai o token da URL (?token=... ou path)
    const searchParams = new URLSearchParams(window.location.search);
    const tokenUrl = searchParams.get('token') || searchParams.get('redefinir_senha') || '';
    setToken(tokenUrl);

    if (!tokenUrl) {
      setErroValidacao('Link inválido. O link de redefinição precisa conter um token seguro.');
      setLoadingValidacao(false);
      return;
    }

    // Valida o token no backend
    fetch(`/api/auth/validar-token-redefinicao?token=${encodeURIComponent(tokenUrl)}`)
      .then(res => res.json())
      .then(data => {
        if (data.valido) {
          setDadosUsuario(data);
        } else {
          setErroValidacao(data.message || 'Link expirado ou inválido. Solicite um novo link.');
        }
      })
      .catch(err => {
        console.error('Erro ao validar token:', err);
        setErroValidacao('Falha ao conectar com o servidor. Verifique sua conexão.');
      })
      .finally(() => {
        setLoadingValidacao(false);
      });
  }, []);

  const handleSalvarSenha = async (e) => {
    e.preventDefault();
    setErroForm('');

    if (!novaSenha || !confirmarSenha) {
      setErroForm('Preencha os dois campos de senha.');
      return;
    }

    if (novaSenha.length < 3) {
      setErroForm('A senha deve conter no mínimo 3 caracteres.');
      return;
    }

    if (novaSenha !== confirmarSenha) {
      setErroForm('As senhas não coincidem. Digite a mesma senha nos dois campos.');
      return;
    }

    try {
      setSalvando(true);
      const res = await fetch('/api/auth/redefinir-senha-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, novaSenha })
      });

      const data = await res.json();
      if (res.ok && data.sucesso) {
        setSucesso(true);
      } else {
        setErroForm(data.message || 'Erro ao definir nova senha. Tente novamente.');
      }
    } catch (err) {
      console.error('Erro:', err);
      setErroForm('Erro de conexão com o servidor.');
    } finally {
      setSalvando(false);
    }
  };

  const handleIrParaLogin = () => {
    window.location.href = '/';
  };

  return (
    <div className={styles.container}>
      <div className={styles.card}>
        <div className={styles.header}>
          <img src={logo} alt="YamaService" className={styles.logo} />
          <h2 className={styles.titulo}>Definição de Senha</h2>
          <p className={styles.subtitulo}>
            Crie sua senha pessoal de acesso ao sistema de forma segura e privativa.
          </p>

          {dadosUsuario && (
            <div className={styles.badgeUsuario}>
              <UserCheck size={16} style={{ color: 'var(--cor-destaque)' }} />
              <span>{dadosUsuario.nome} (@{dadosUsuario.username})</span>
            </div>
          )}
        </div>

        {loadingValidacao ? (
          <div style={{ textAlign: 'center', padding: '30px 0' }}>
            <div className={styles.spinner} />
            <p style={{ color: 'var(--cor-texto-secundario)', fontSize: '0.85rem' }}>
              Validando link de acesso seguro...
            </p>
          </div>
        ) : erroValidacao ? (
          <div className={styles.sucessoCard}>
            <div style={{
              width: 54, height: 54, borderRadius: '50%',
              backgroundColor: 'rgba(239, 68, 68, 0.15)', color: 'var(--cor-erro)',
              display: 'flex', alignItems: 'center', justifyContent: 'center'
            }}>
              <AlertCircle size={28} />
            </div>
            <h3 className={styles.sucessoTitulo} style={{ color: 'var(--cor-erro)' }}>Link Não Disponível</h3>
            <p className={styles.sucessoTexto}>{erroValidacao}</p>
            <button type="button" className={styles.btnIrLogin} onClick={handleIrParaLogin}>
              Voltar ao Início
            </button>
          </div>
        ) : sucesso ? (
          <div className={styles.sucessoCard}>
            <div className={styles.sucessoIcone}>
              <CheckCircle2 size={32} />
            </div>
            <h3 className={styles.sucessoTitulo}>Senha Definida com Sucesso!</h3>
            <p className={styles.sucessoTexto}>
              Sua nova credencial foi cadastrada e criptografada com segurança. Agora você já pode entrar no sistema normalmente.
            </p>
            <button type="button" className={styles.btnIrLogin} onClick={handleIrParaLogin}>
              <span>Ir para a Tela de Login</span>
              <ArrowRight size={16} />
            </button>
          </div>
        ) : (
          <form onSubmit={handleSalvarSenha} className={styles.form}>
            {erroForm && (
              <div className={styles.erroAlerta}>
                <AlertCircle size={16} style={{ flexShrink: 0 }} />
                <span>{erroForm}</span>
              </div>
            )}

            <div className={styles.inputGroup}>
              <label className={styles.label}>
                <Lock size={14} style={{ color: 'var(--cor-destaque)' }} />
                <span>Nova Senha:</span>
              </label>
              <div className={styles.inputWrapper}>
                <Lock size={17} className={styles.inputIcon} />
                <input
                  type={mostrarSenha ? 'text' : 'password'}
                  className={styles.input}
                  placeholder="Digite sua nova senha..."
                  value={novaSenha}
                  onChange={(e) => setNovaSenha(e.target.value)}
                  autoFocus
                  required
                />
                <button
                  type="button"
                  className={styles.toggleEyeBtn}
                  onClick={() => setMostrarSenha(!mostrarSenha)}
                  title={mostrarSenha ? 'Ocultar senha' : 'Ver senha'}
                >
                  {mostrarSenha ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>

            <div className={styles.inputGroup}>
              <label className={styles.label}>
                <Lock size={14} style={{ color: 'var(--cor-destaque)' }} />
                <span>Confirmar Nova Senha:</span>
              </label>
              <div className={styles.inputWrapper}>
                <Lock size={17} className={styles.inputIcon} />
                <input
                  type={mostrarConfirmar ? 'text' : 'password'}
                  className={styles.input}
                  placeholder="Repita a nova senha para confirmar..."
                  value={confirmarSenha}
                  onChange={(e) => setConfirmarSenha(e.target.value)}
                  required
                />
                <button
                  type="button"
                  className={styles.toggleEyeBtn}
                  onClick={() => setMostrarConfirmar(!mostrarConfirmar)}
                  title={mostrarConfirmar ? 'Ocultar senha' : 'Ver senha'}
                >
                  {mostrarConfirmar ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>

            <button type="submit" disabled={salvando} className={styles.btnSalvar}>
              {salvando ? 'Salvando Senha...' : (
                <>
                  <CheckCircle2 size={18} />
                  <span>Salvar Minha Senha</span>
                </>
              )}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};

export default RedefinirSenhaScreen;

