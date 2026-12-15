// Random but plausible AI driver names by nationality.
'use strict';
const POOLS = {
  'Great Britain': [['James', 'Oliver', 'Harry', 'George', 'Tom', 'Jack', 'Lewis', 'Callum', 'Ben', 'Sam'], ['Walker', 'Hughes', 'Bennett', 'Fletcher', 'Marsh', 'Turner', 'Ashby', 'Kendall', 'Price', 'Doyle']],
  'Germany': [['Lukas', 'Felix', 'Jonas', 'Max', 'Tobias', 'Niklas', 'Stefan', 'Jan', 'Moritz', 'Florian'], ['Becker', 'Hartmann', 'Krause', 'Vogel', 'Brandt', 'Lehmann', 'Schuster', 'Keller', 'Wolf', 'Neumann']],
  'Italy': [['Marco', 'Luca', 'Matteo', 'Andrea', 'Alessio', 'Davide', 'Giorgio', 'Paolo', 'Simone', 'Fabio'], ['Rossi', 'Bianchi', 'Ferrari', 'Conti', 'Galli', 'Moretti', 'Lombardi', 'Fontana', 'Rinaldi', 'Caruso']],
  'France': [['Pierre', 'Louis', 'Hugo', 'Theo', 'Julien', 'Antoine', 'Mathis', 'Nicolas', 'Romain', 'Lucas'], ['Dubois', 'Lefevre', 'Moreau', 'Girard', 'Laurent', 'Fournier', 'Mercier', 'Blanc', 'Garnier', 'Roux']],
  'Spain': [['Carlos', 'Alejandro', 'Pablo', 'Javier', 'Daniel', 'Sergio', 'Alvaro', 'Miguel', 'Raul', 'Diego'], ['Garcia', 'Navarro', 'Ruiz', 'Moreno', 'Serrano', 'Ortega', 'Delgado', 'Castro', 'Vidal', 'Ramos']],
  'Netherlands': [['Daan', 'Sem', 'Thijs', 'Bram', 'Ruben', 'Jesse', 'Niels', 'Stijn'], ['de Vries', 'Bakker', 'Visser', 'Smit', 'Mulder', 'de Boer', 'Dekker', 'Jansen']],
  'Finland': [['Mika', 'Kimi', 'Valtteri', 'Jari', 'Teemu', 'Antti', 'Lauri', 'Joonas'], ['Virtanen', 'Korhonen', 'Makela', 'Nieminen', 'Laine', 'Heikkinen', 'Koskinen', 'Salo']],
  'Brazil': [['Rafael', 'Felipe', 'Gabriel', 'Thiago', 'Bruno', 'Rodrigo', 'Caio', 'Enzo'], ['Silva', 'Souza', 'Costa', 'Pereira', 'Almeida', 'Barbosa', 'Rocha', 'Teixeira']],
  'USA': [['Ryan', 'Tyler', 'Josh', 'Kyle', 'Austin', 'Connor', 'Logan', 'Blake'], ['Miller', 'Parker', 'Hayes', 'Brooks', 'Reed', 'Carter', 'Mitchell', 'Coleman']],
  'Australia': [['Mitch', 'Liam', 'Jake', 'Cooper', 'Riley', 'Nate', 'Josh', 'Lachlan'], ['Kelly', 'Murray', 'Hammond', 'Ryan', 'Stewart', 'Ward', 'Watson', 'Hall']],
  'Japan': [['Kenta', 'Yuki', 'Takumi', 'Ren', 'Haruto', 'Sho', 'Daiki', 'Kaito'], ['Sato', 'Takahashi', 'Nakamura', 'Kobayashi', 'Yamamoto', 'Inoue', 'Kimura', 'Hayashi']],
  'Belgium': [['Stoffel', 'Thomas', 'Maxime', 'Arno', 'Jens', 'Wout'], ['Peeters', 'Janssens', 'Maes', 'Claes', 'Wouters', 'Goossens']],
  'Mexico': [['Sergio', 'Esteban', 'Mateo', 'Emilio', 'Ricardo'], ['Hernandez', 'Lopez', 'Gutierrez', 'Mendoza', 'Salazar']],
  'Canada': [['Nicholas', 'Logan', 'Owen', 'Ethan', 'Marc'], ['Tremblay', 'Gagnon', 'Roy', 'Bouchard', 'Campbell']],
  'Sweden': [['Erik', 'Oscar', 'Anton', 'Viktor', 'Gustav'], ['Lindqvist', 'Berg', 'Holm', 'Nyberg', 'Sandberg']],
  'Denmark': [['Mads', 'Kasper', 'Frederik', 'Rasmus'], ['Nielsen', 'Holm', 'Lund', 'Kjaer']],
  'Poland': [['Kacper', 'Jakub', 'Mateusz', 'Piotr'], ['Nowak', 'Kowalski', 'Wisniewski', 'Zielinski']],
  'Austria': [['Lukas', 'David', 'Philipp', 'Christian'], ['Gruber', 'Huber', 'Steiner', 'Pichler']],
  'Switzerland': [['Nico', 'Fabio', 'Yannick', 'Marcel'], ['Meier', 'Frei', 'Baumann', 'Graf']],
  'Argentina': [['Franco', 'Agustin', 'Nicolas', 'Facundo'], ['Fernandez', 'Romero', 'Sosa', 'Acosta']],
  'Monaco': [['Charles', 'Arthur', 'Louis'], ['Grimaldi', 'Pastor', 'Rey']],
  'New Zealand': [['Liam', 'Brendon', 'Shane', 'Hayden'], ['McLaughlin', 'Armstrong', 'Paterson', 'Reid']],
};

function rand(a, rng) { return a[Math.floor(rng() * a.length)]; }

function makeDrivers(count, rng) {
  rng = rng || Math.random;
  const nats = Object.keys(POOLS);
  const used = new Set();
  const out = [];
  let guard = 0;
  while (out.length < count && guard++ < 5000) {
    const nat = rand(nats, rng);
    const name = rand(POOLS[nat][0], rng) + ' ' + rand(POOLS[nat][1], rng);
    const last = name.split(' ').slice(1).join(' ');
    if (used.has(name) || used.has('L:' + last)) continue;
    used.add(name); used.add('L:' + last);
    out.push({ name, nationality: nat });
  }
  return out;
}

module.exports = { makeDrivers, NATIONALITIES: Object.keys(POOLS).sort() };
