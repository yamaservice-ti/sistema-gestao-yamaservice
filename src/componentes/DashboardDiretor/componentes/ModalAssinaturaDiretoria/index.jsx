import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  PenTool,
  Upload,
  RotateCcw,
  Check,
  X,
  ShieldCheck,
  User,
  Award,
  CheckCircle2,
  Undo2,
  Eraser
} from 'lucide-react';
import styles from './ModalAssinaturaDiretoria.module.css';

const ModalAssinaturaDiretoria = ({ isOpen, onClose, onAssinaturaSalva, cotaçãoParaAprovar = null }) => {
  const [modo, setModo] = useState('desenhar'); // 'desenhar' | 'upload'

  // Identificação do usuário logado na sessão ativa
  const usuarioLogado = (() => {
    try {
      const u = JSON.parse(localStorage.getItem('almoxarifado_user') || '{}');
      return (u.nome || u.name || '').trim();
    } catch (_) {
      return '';
    }
  })();

  const nomePadrao = usuarioLogado || 'Kazunori Yamaguchi';
  const cargoPadrao = 'Diretoria Executiva / Presidência';

  const [nomeDiretor, setNomeDiretor] = useState(nomePadrao);
  const [cargoDiretor, setCargoDiretor] = useState(cargoPadrao);
  const [assinaturaExistente, setAssinaturaExistente] = useState(null);
  const [dataAtualizacao, setDataAtualizacao] = useState(null);
  const [carregando, setCarregando] = useState(false);
  const [hasDesenho, setHasDesenho] = useState(false);

  // Controles de caneta estilo apps profissionais de assinatura
  const [corCaneta, setCorCaneta] = useState('#1d4ed8'); // Azul Contratual Oficial
  const [espessura, setEspessura] = useState(3.4); // Traço Médio

  const canvasRef = useRef(null);
  const fileInputRef = useRef(null);
  const isDrawingRef = useRef(false);
  const strokesRef = useRef([]); // Histórico de traços finalizados: [{ color, width, points: [{x, y}] }]
  const currentStrokeRef = useRef(null); // Traço atualmente sendo desenhado

  // Carrega a assinatura atualmente salva no banco
  useEffect(() => {
    if (!isOpen) return;

    const carregarAssinatura = async () => {
      try {
        const res = await fetch('/api/diretoria/assinatura');
        if (res.ok) {
          const data = await res.json();
          if (data && data.assinatura) {
            setAssinaturaExistente(data.assinatura);
            if (usuarioLogado) {
              setNomeDiretor(usuarioLogado);
            } else if (data.nome) {
              setNomeDiretor(data.nome);
            }
            if (data.cargo) setCargoDiretor(data.cargo);
            if (data.atualizadoEm) setDataAtualizacao(data.atualizadoEm);
          }
        }
      } catch (err) {
        console.error('Erro ao buscar assinatura da diretoria:', err);
      }
    };

    carregarAssinatura();
  }, [isOpen, usuarioLogado]);

  // Função utilitária para redesenhar todos os traços armazenados
  const redrawAll = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const rect = canvas.getBoundingClientRect();
    ctx.clearRect(0, 0, rect.width, rect.height);

    strokesRef.current.forEach(stroke => {
      const points = stroke.points;
      if (!points || points.length === 0) return;

      ctx.save();
      ctx.strokeStyle = stroke.color;
      ctx.lineWidth = stroke.width;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      if (points.length === 1) {
        ctx.beginPath();
        ctx.arc(points[0].x, points[0].y, stroke.width / 2, 0, Math.PI * 2);
        ctx.fillStyle = stroke.color;
        ctx.fill();
        ctx.restore();
        return;
      }

      ctx.beginPath();
      ctx.moveTo(points[0].x, points[0].y);

      if (points.length === 2) {
        ctx.lineTo(points[1].x, points[1].y);
        ctx.stroke();
        ctx.restore();
        return;
      }

      // Interpolação Bezier Quadrática por Pontos Médios para máxima suavidade caligráfica
      for (let i = 1; i < points.length - 1; i++) {
        const current = points[i];
        const next = points[i + 1];
        const midX = (current.x + next.x) / 2;
        const midY = (current.y + next.y) / 2;
        ctx.quadraticCurveTo(current.x, current.y, midX, midY);
      }

      const last = points[points.length - 1];
      const secondLast = points[points.length - 2];
      ctx.quadraticCurveTo(secondLast.x, secondLast.y, last.x, last.y);

      ctx.stroke();
      ctx.restore();
    });
  }, []);

  // Configuração do Canvas com suporte a Retina / Alta Resolução (DPR)
  const setupCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    const dpr = Math.max(window.devicePixelRatio || 1, 2);
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;

    const ctx = canvas.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0); // Reseta matriz
    ctx.scale(dpr, dpr);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    redrawAll();
  }, [redrawAll]);

  useEffect(() => {
    if (!isOpen || modo !== 'desenhar') return;
    const timer = setTimeout(setupCanvas, 50);

    const handleResize = () => {
      setupCanvas();
    };

    window.addEventListener('resize', handleResize);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('resize', handleResize);
    };
  }, [isOpen, modo, setupCanvas]);

  // Atalhos de teclado (Ctrl+Z para desfazer, Esc para fechar)
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        onClose();
      } else if ((e.ctrlKey || e.metaKey) && (e.key === 'z' || e.key === 'Z')) {
        if (modo === 'desenhar') {
          e.preventDefault();
          desfazerUltimoTraco();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  });

  if (!isOpen) return null;

  const getCanvasPos = (e) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    return {
      x: clientX - rect.left,
      y: clientY - rect.top
    };
  };

  const startDrawing = (e) => {
    if (e.cancelable && (e.type === 'touchstart' || e.type === 'touchmove')) {
      e.preventDefault();
    }
    isDrawingRef.current = true;
    const canvas = canvasRef.current;
    if (!canvas) return;

    const pos = getCanvasPos(e);
    currentStrokeRef.current = {
      color: corCaneta,
      width: espessura,
      points: [pos]
    };

    const ctx = canvas.getContext('2d');
    ctx.save();
    ctx.fillStyle = corCaneta;
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, espessura / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    setHasDesenho(true);
  };

  const draw = (e) => {
    if (!isDrawingRef.current || !currentStrokeRef.current) return;
    if (e.cancelable && (e.type === 'touchmove' || e.type === 'touchstart')) {
      e.preventDefault();
    }
    const canvas = canvasRef.current;
    if (!canvas) return;

    const pos = getCanvasPos(e);
    const stroke = currentStrokeRef.current;
    stroke.points.push(pos);
    const points = stroke.points;
    const ctx = canvas.getContext('2d');

    if (points.length >= 3) {
      const i = points.length - 2;
      const prev = points[i - 1];
      const curr = points[i];
      const next = points[i + 1];

      const prevMidX = (prev.x + curr.x) / 2;
      const prevMidY = (prev.y + curr.y) / 2;
      const currMidX = (curr.x + next.x) / 2;
      const currMidY = (curr.y + next.y) / 2;

      ctx.save();
      ctx.strokeStyle = stroke.color;
      ctx.lineWidth = stroke.width;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(prevMidX, prevMidY);
      ctx.quadraticCurveTo(curr.x, curr.y, currMidX, currMidY);
      ctx.stroke();
      ctx.restore();
    } else if (points.length === 2) {
      ctx.save();
      ctx.strokeStyle = stroke.color;
      ctx.lineWidth = stroke.width;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(points[0].x, points[0].y);
      const midX = (points[0].x + points[1].x) / 2;
      const midY = (points[0].y + points[1].y) / 2;
      ctx.lineTo(midX, midY);
      ctx.stroke();
      ctx.restore();
    }
  };

  const stopDrawing = () => {
    if (isDrawingRef.current && currentStrokeRef.current) {
      strokesRef.current.push(currentStrokeRef.current);
      currentStrokeRef.current = null;
    }
    isDrawingRef.current = false;
  };

  const desfazerUltimoTraco = () => {
    if (strokesRef.current.length > 0) {
      strokesRef.current.pop();
      redrawAll();
      setHasDesenho(strokesRef.current.length > 0);
    }
  };

  const limparCanvas = () => {
    strokesRef.current = [];
    currentStrokeRef.current = null;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const rect = canvas.getBoundingClientRect();
    ctx.clearRect(0, 0, rect.width, rect.height);
    setHasDesenho(false);
  };

  // Recorte automático de margens transparentes (Auto-crop Bounding Box)
  const recortarCanvasAssinatura = (canvas) => {
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    const imgData = ctx.getImageData(0, 0, w, h);
    const data = imgData.data;

    let minX = w, minY = h, maxX = 0, maxY = 0;
    let hasPixels = false;

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const alpha = data[(y * w + x) * 4 + 3];
        if (alpha > 15) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
          hasPixels = true;
        }
      }
    }

    if (!hasPixels) return canvas.toDataURL('image/png');

    const dpr = Math.max(window.devicePixelRatio || 1, 2);
    const padding = Math.round(28 * dpr);
    const cropX = Math.max(0, minX - padding);
    const cropY = Math.max(0, minY - padding);
    const cropW = Math.min(w - cropX, (maxX - minX) + padding * 2);
    const cropH = Math.min(h - cropY, (maxY - minY) + padding * 2);

    const cropCanvas = document.createElement('canvas');
    cropCanvas.width = cropW;
    cropCanvas.height = cropH;
    const cropCtx = cropCanvas.getContext('2d');
    cropCtx.drawImage(canvas, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);

    return cropCanvas.toDataURL('image/png');
  };

  const handleFileUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      alert('Por favor, selecione um arquivo de imagem válido (PNG ou JPG).');
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      const base64 = event.target?.result;
      if (base64) {
        setAssinaturaExistente(base64);
        setHasDesenho(true);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSalvar = async () => {
    let assinaturaFinal = null;

    if (modo === 'desenhar') {
      const canvas = canvasRef.current;
      if (canvas && hasDesenho) {
        assinaturaFinal = recortarCanvasAssinatura(canvas);
      } else if (assinaturaExistente) {
        assinaturaFinal = assinaturaExistente;
      }
    } else {
      assinaturaFinal = assinaturaExistente;
    }

    if (!assinaturaFinal) {
      alert('Por favor, desenhe a sua assinatura no quadro ou faça o upload de uma imagem antes de salvar.');
      return;
    }

    try {
      setCarregando(true);
      const res = await fetch('/api/diretoria/assinatura', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          assinatura: assinaturaFinal,
          nome: nomeDiretor,
          cargo: cargoDiretor
        })
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.erro || 'Falha ao salvar assinatura');
      }

      try {
        localStorage.setItem('assinatura_diretoria', assinaturaFinal);
        localStorage.setItem('nome_diretor_aprovador', nomeDiretor);
      } catch (_) {}

      if (onAssinaturaSalva) {
        onAssinaturaSalva({
          assinatura: assinaturaFinal,
          nome: nomeDiretor,
          cargo: cargoDiretor,
          cotaçãoParaAprovar
        });
      }

      onClose();
    } catch (err) {
      console.error('Erro ao salvar assinatura:', err);
      alert('Erro ao salvar assinatura oficial: ' + err.message);
    } finally {
      setCarregando(false);
    }
  };

  return (
    <div className={styles.modalOverlay} onClick={onClose}>
      <div className={styles.modalContent} onClick={(e) => e.stopPropagation()}>
        
        {/* CABEÇALHO EXECUTIVO */}
        <div className={styles.modalHeader}>
          <div className={styles.modalTitleWrapper}>
            <div className={styles.iconCircle}>
              <Award size={20} />
            </div>
            <div>
              <div className={styles.topBadge}>ALÇADA DA DIRETORIA EXECUTIVA</div>
              <h2 className={styles.modalTitle}>Assinatura Digital Oficial</h2>
              <p className={styles.modalSubtitle}>
                {cotaçãoParaAprovar 
                  ? `Homologação Executiva da Cotação Req. #${cotaçãoParaAprovar.id || cotaçãoParaAprovar.codigo}`
                  : 'Cadastro de rubrica digital de alta fidelidade para deliberações e compras'
                }
              </p>
            </div>
          </div>
          <button className={styles.btnClose} onClick={onClose} title="Fechar modal (ESC)">
            <X size={18} />
          </button>
        </div>

        {/* CORPO DO MODAL */}
        <div className={styles.modalBody}>
          
          {/* BARRA DE CREDENCIAIS DO SIGNATÁRIO (COMPACTA E EXECUTIVA) */}
          <div className={styles.credencialBarra}>
            <div className={styles.credencialItem}>
              <User size={15} className={styles.credencialIcone} />
              <div className={styles.credencialTextos}>
                <span className={styles.credencialRotulo}>Signatário Autenticado</span>
                <strong className={styles.credencialValor}>{nomeDiretor}</strong>
              </div>
            </div>

            <div className={styles.credencialDivisor} />

            <div className={styles.credencialItem}>
              <ShieldCheck size={15} className={styles.credencialIcone} />
              <div className={styles.credencialTextos}>
                <span className={styles.credencialRotulo}>Cargo Institucional</span>
                <strong className={styles.credencialValor}>{cargoDiretor}</strong>
              </div>
            </div>

            <div className={styles.credencialDivisor} />

            <div className={styles.credencialItem}>
              <CheckCircle2 size={15} className={styles.credencialIconeSucesso} />
              <div className={styles.credencialTextos}>
                <span className={styles.credencialRotulo}>Status de Alçada</span>
                <span className={styles.credencialBadge}>Homologação Habilitada</span>
              </div>
            </div>
          </div>

          {/* SELEÇÃO DO MODO: DESENHAR OU UPLOAD */}
          <div className={styles.segmentedControl}>
            <button 
              type="button"
              className={`${styles.segmentBtn} ${modo === 'desenhar' ? styles.segmentBtnAtivo : ''}`}
              onClick={() => setModo('desenhar')}
            >
              <PenTool size={14} />
              <span>Desenhar Assinatura na Tela</span>
            </button>
            <button 
              type="button"
              className={`${styles.segmentBtn} ${modo === 'upload' ? styles.segmentBtnAtivo : ''}`}
              onClick={() => setModo('upload')}
            >
              <Upload size={14} />
              <span>Importar Arquivo de Rubrica (PNG/JPG)</span>
            </button>
          </div>

          {/* QUADRO DE ASSINATURA PROFISSIONAL AMPLO */}
          {modo === 'desenhar' && (
            <div className={styles.canvasContainer}>
              
              {/* BARRA DE FERRAMENTAS DO PAD ESTILO DOCUSIGN */}
              <div className={styles.canvasToolbar}>
                
                {/* Seletor de Tinta */}
                <div className={styles.toolbarGrupo}>
                  <span className={styles.toolbarRotulo}>Tinta:</span>
                  <div className={styles.grupoBotoes}>
                    <button
                      type="button"
                      className={`${styles.btnCor} ${corCaneta === '#1d4ed8' ? styles.btnCorAtivo : ''}`}
                      onClick={() => setCorCaneta('#1d4ed8')}
                      title="Azul Contratual Oficial (Recomendado para distinguir de cópias)"
                    >
                      <span className={styles.pontoCor} style={{ background: '#1d4ed8' }} />
                      <span>Azul Contratual</span>
                    </button>
                    <button
                      type="button"
                      className={`${styles.btnCor} ${corCaneta === '#0f172a' ? styles.btnCorAtivo : ''}`}
                      onClick={() => setCorCaneta('#0f172a')}
                      title="Preto Corporativo"
                    >
                      <span className={styles.pontoCor} style={{ background: '#0f172a' }} />
                      <span>Preto</span>
                    </button>
                  </div>
                </div>

                {/* Seletor de Espessura */}
                <div className={styles.toolbarGrupo}>
                  <span className={styles.toolbarRotulo}>Traço:</span>
                  <div className={styles.grupoBotoes}>
                    <button
                      type="button"
                      className={`${styles.btnTraco} ${espessura === 2.2 ? styles.btnTracoAtivo : ''}`}
                      onClick={() => setEspessura(2.2)}
                      title="Calibre Fino"
                    >
                      Fino
                    </button>
                    <button
                      type="button"
                      className={`${styles.btnTraco} ${espessura === 3.4 ? styles.btnTracoAtivo : ''}`}
                      onClick={() => setEspessura(3.4)}
                      title="Calibre Médio (Ideal)"
                    >
                      Médio
                    </button>
                    <button
                      type="button"
                      className={`${styles.btnTraco} ${espessura === 5.0 ? styles.btnTracoAtivo : ''}`}
                      onClick={() => setEspessura(5.0)}
                      title="Calibre Marcante"
                    >
                      Marcante
                    </button>
                  </div>
                </div>

                {/* Ações de Desfazer e Limpar */}
                <div className={styles.toolbarAcoes}>
                  <button 
                    type="button" 
                    className={styles.btnAcaoPad} 
                    onClick={desfazerUltimoTraco}
                    disabled={!hasDesenho}
                    title="Desfazer o último traço desenhado (Ctrl+Z)"
                  >
                    <Undo2 size={13} />
                    <span>Desfazer</span>
                  </button>
                  <button 
                    type="button" 
                    className={`${styles.btnAcaoPad} ${styles.btnAcaoPerigo}`} 
                    onClick={limparCanvas}
                    disabled={!hasDesenho}
                    title="Limpar quadro e recomeçar assinatura"
                  >
                    <Eraser size={13} />
                    <span>Limpar Tudo</span>
                  </button>
                </div>
              </div>

              {/* ÁREA DO CANVAS AMPLO COM LINHA DE BASE */}
              <div className={styles.canvasWrapper}>
                <canvas 
                  ref={canvasRef}
                  className={styles.canvasArea}
                  onMouseDown={startDrawing}
                  onMouseMove={draw}
                  onMouseUp={stopDrawing}
                  onMouseLeave={stopDrawing}
                  onTouchStart={startDrawing}
                  onTouchMove={draw}
                  onTouchEnd={stopDrawing}
                />

                {/* Linha de Base Estilo Notarial */}
                <div className={styles.canvasBaselineWrapper}>
                  <span className={styles.canvasBaselineX}>✕</span>
                  <div className={styles.canvasBaselineLine} />
                  <span className={styles.canvasBaselineLabel}>Linha Oficial de Assinatura</span>
                </div>

                {/* Dica Flutuante se Vazio */}
                {!hasDesenho && (
                  <div className={styles.canvasDicaCentro}>
                    <PenTool size={22} className={styles.dicaIcone} />
                    <span>Desenhe sua assinatura ou rubrica aqui com o mouse, touchpad ou tela touch</span>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ÁREA DE UPLOAD */}
          {modo === 'upload' && (
            <div className={styles.uploadContainer}>
              <input 
                type="file" 
                ref={fileInputRef}
                onChange={handleFileUpload}
                accept="image/png, image/jpeg, image/jpg"
                style={{ display: 'none' }}
              />
              <div 
                className={styles.uploadArea}
                onClick={() => fileInputRef.current?.click()}
              >
                <div className={styles.uploadIconCircle}>
                  <Upload size={22} />
                </div>
                <div className={styles.uploadText}>Clique para selecionar imagem da assinatura</div>
                <div className={styles.uploadSubtext}>Formatos suportados: PNG (fundo transparente recomendado) ou JPG de alta resolução</div>
              </div>
            </div>
          )}

          {/* PRÉ-VISUALIZAÇÃO COMPACTA DE ASSINATURA ATIVA */}
          {assinaturaExistente && (
            <div className={styles.previewExistente}>
              <div className={styles.previewInfo}>
                <div className={styles.previewTitulo}>
                  <CheckCircle2 size={14} color="var(--cor-sucesso)" />
                  <span>Rubrica Digital Ativa no Sistema</span>
                </div>
                <div className={styles.previewMeta}>
                  {dataAtualizacao ? `Registrada em: ${new Date(dataAtualizacao).toLocaleDateString('pt-BR')}` : 'Pronta para uso oficial'}
                </div>
              </div>
              <div className={styles.previewImgBox}>
                <img src={assinaturaExistente} alt="Rubrica Atual" className={styles.previewImg} />
              </div>
            </div>
          )}
        </div>

        {/* RODAPÉ DO MODAL */}
        <div className={styles.modalFooter}>
          <button type="button" className={styles.btnCancelar} onClick={onClose} disabled={carregando}>
            Cancelar
          </button>
          <button 
            type="button" 
            className={styles.btnSalvar} 
            onClick={handleSalvar}
            disabled={carregando}
          >
            <Check size={16} />
            <span>{cotaçãoParaAprovar ? 'Salvar & Homologar Cotação' : 'Salvar Assinatura Oficial'}</span>
          </button>
        </div>

      </div>
    </div>
  );
};

export default ModalAssinaturaDiretoria;
