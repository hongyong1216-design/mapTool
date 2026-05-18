import { tools, statusLabels } from '../shared/tools-registry.js'

const grid = document.getElementById('toolGrid')

for (const tool of tools) {
  const card = document.createElement('a')
  card.className = 'tool-card'
  card.href = tool.href
  card.dataset.status = tool.status

  const status = statusLabels[tool.status]
  const badge = status
    ? `<span class="badge" style="color:${status.color}">${status.text}</span>`
    : ''

  card.innerHTML = `
    ${badge}
    <div class="icon">${tool.icon}</div>
    <div class="name">${tool.name}</div>
    <div class="desc">${tool.description}</div>
  `

  grid.appendChild(card)
}
