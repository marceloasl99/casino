import { Router, Response } from 'express';
import siweRouter from './siwe.router';
import { AuthService } from './auth.service';
import { requireAuth, AuthenticatedRequest } from './auth.middleware';

const router = Router();

router.post('/register', async (req, res: Response) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) {
      return res.status(400).json({ error: 'Username and password are required' });
    }
    const result = await AuthService.register(username, password);
    return res.status(201).json(result);
  } catch (err: any) {
    return res.status(400).json({ error: err.message || 'Registration failed' });
  }
});

router.post('/login', async (req, res: Response) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) {
      return res.status(400).json({ error: 'Username and password are required' });
    }
    const result = await AuthService.login(username, password);
    return res.json(result);
  } catch (err: any) {
    return res.status(401).json({ error: err.message || 'Authentication failed' });
  }
});

router.get('/me', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const profile = await AuthService.getUserProfile(req.user!.userId);
    return res.json(profile);
  } catch (err: any) {
    return res.status(404).json({ error: err.message || 'User not found' });
  }
});

router.put('/preferences', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { preferences } = req.body;
    const updated = await AuthService.updatePreferences(req.user!.userId, preferences);
    return res.json({ preferences: updated });
  } catch (err: any) {
    return res.status(400).json({ error: err.message || 'Failed to update preferences' });
  }
});

router.use('/web3', siweRouter);

export default router;
