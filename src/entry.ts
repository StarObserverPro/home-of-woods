import { createEntryScreen } from './ui/entry-screen.ts';
import './ui/timber/theme.css';
import './ui/entry.css';

const root = document.querySelector<HTMLElement>('#root')!;
const screen = createEntryScreen(document.querySelector<HTMLElement>('#game-entry')!);

async function openGame() {
  const firstAttempt = screen.begin();
  try {
    await firstAttempt.artwork;
    await firstAttempt.loadModule();
    const { mountGame } = await import('./main.tsx');
    mountGame(root, { screen, firstAttempt });
  } catch (error) {
    console.error('Game module failed to load', error);
    firstAttempt.fail('游戏文件暂时无法加载，请重试。', () => location.reload());
  }
}

void openGame();
