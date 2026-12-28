// Página do Monitor de Notas SAP — funil do cliente piloto (menu, cabeçalho e revelar vêm do conectores.js)
{
  const funil = [
    ['Notas fiscais publicadas ou atualizadas em 10 dias', 30, ''],
    ['Descartadas: não valem para o sistema ou fora do escopo', 15, 'fraco'],
    ['Relevantes já aplicadas ou só informativas', 6, 'fraco'],
    ['Valem para o sistema e nem foram baixadas', 8, 'quente'],
    ['Versão nova de nota já aplicada', 1, 'quente'],
  ];
  const lista = document.getElementById('funil');
  funil.forEach(([texto, n, classe]) => {
    const li = document.createElement('li');
    if (classe) li.className = classe;
    const linha = document.createElement('div');
    linha.className = 'funil-linha';
    const rotulo = document.createElement('span');
    rotulo.textContent = texto;
    const valor = document.createElement('strong');
    valor.textContent = String(n);
    linha.append(rotulo, valor);
    const barra = document.createElement('div');
    barra.className = 'funil-barra';
    barra.style.width = `${Math.max(4, (n / 30) * 100)}%`;
    li.append(linha, barra);
    lista.appendChild(li);
  });
}
