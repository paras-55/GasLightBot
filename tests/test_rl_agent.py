import json

from attacker.q_impostor import ImpostorTrainingEnv, QLearningImpostor


def test_reset_returns_valid_four_feature_state():
    env = ImpostorTrainingEnv()

    state = env.reset(seed=12)

    assert isinstance(state, tuple)
    assert len(state) == 4
    assert 0 <= state[0] < 5
    assert state[1] in (0, 1, 2)
    assert state[2] in (0, 1)
    assert state[3] in (0, 1, 2)


def test_step_returns_valid_values_for_every_action():
    for action in range(6):
        env = ImpostorTrainingEnv(max_ticks=10)
        env.reset(seed=100 + action)

        next_state, reward, done, info = env.step(action)

        assert isinstance(next_state, tuple)
        assert len(next_state) == 4
        assert isinstance(reward, float)
        assert isinstance(done, bool)
        assert isinstance(info, dict)
        assert info["action"] == action


def test_q_update_moves_values_in_reward_direction():
    learner = QLearningImpostor(alpha=0.5, gamma=0.0, epsilon=0.0)
    positive_state = (0, 0, 1, 0)
    negative_state = (1, 1, 0, 1)

    learner.update(positive_state, 2, 4.0, positive_state, True)
    learner.update(negative_state, 4, -4.0, negative_state, True)

    assert learner.q_table[positive_state][2] == 2.0
    assert learner.q_table[negative_state][4] == -2.0


def test_q_table_save_and_load_round_trip(tmp_path):
    learner = QLearningImpostor(seed=3)
    learner.update((2, 1, 1, 2), 5, 3.5, (1, 0, 1, 1), True)
    policy_path = tmp_path / "policy.json"

    learner.save(str(policy_path))
    loaded = QLearningImpostor()
    loaded.load(str(policy_path))

    assert json.loads(policy_path.read_text(encoding="utf-8"))["q_table"]
    assert loaded.q_table == learner.q_table


def test_fixed_seed_produces_reproducible_training_rewards():
    def train_rewards() -> list[float]:
        env = ImpostorTrainingEnv(max_ticks=30)
        learner = QLearningImpostor(seed=77)
        rewards: list[float] = []
        for episode in range(4):
            state = env.reset(seed=500 + episode)
            total_reward = 0.0
            done = False
            while not done:
                action = learner.select_action(state)
                next_state, reward, done, _ = env.step(action)
                learner.update(state, action, reward, next_state, done)
                state = next_state
                total_reward += reward
            rewards.append(total_reward)
            learner.decay_epsilon()
        return rewards

    assert train_rewards() == train_rewards()
